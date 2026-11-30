// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// HyperEVM's CoreWriter system contract (0x3333...3333). Every action it receives runs on
/// the HyperCore account of the contract that called it.
interface ICoreWriter {
    function sendRawAction(bytes calldata data) external;
}

interface IOrderRouter {
    function backend() external view returns (address);
}

/// A user's own HyperCore trading account on HyperEVM.
///
/// HyperEVM's CoreWriter acts only on the caller's own HyperCore account, so Vexlon cannot
/// trade a wallet's account directly. Each user deploys one vault instead. The vault address
/// is the user everywhere in Vexlon: its rules, keeper grants, fee balance and HyperCore
/// position all belong to it.
///
/// Two lanes, nothing else:
///   owner   `exec` any call and `coreAction` any HyperCore action: deposit, withdraw,
///           trade by hand, set rules, grant keepers. Only the owner can move funds.
///   Vexlon  `placeOrder`, callable only by the order backend this vault trusts. The vault
///           builds the action itself: always a limit order, always IOC. No other action id
///           can come through this lane, so no Vexlon contract can withdraw or transfer.
///
/// The trusted backend is pinned when the vault is created. If Vexlon's admin later swaps
/// the OrderSink backend, this vault keeps trusting the old one until its owner calls
/// `acceptBackend`. Admin can therefore never put a new contract in front of a user's funds.
contract VexlonVault {
    uint8 public constant TIF_IOC = 3;
    bytes4 public constant LIMIT_ORDER_HEADER = 0x01000001; // version 1, action id 1

    address public immutable owner;
    IOrderRouter public immutable sink;
    ICoreWriter public immutable coreWriter;
    address public orderBackend;

    event Executed(address indexed target, uint256 value, bytes data);
    event CoreAction(bytes action);
    event BackendAccepted(address indexed backend);
    event OrderPlaced(uint32 indexed asset, bool isBuy, uint64 limitPx, uint64 sz, bool reduceOnly, uint128 cloid);

    error NotOwner();
    error NotOrderBackend();
    error ZeroAddress();

    constructor(address owner_, address sink_, address coreWriter_) {
        if (owner_ == address(0) || sink_ == address(0) || coreWriter_ == address(0)) revert ZeroAddress();
        owner = owner_;
        sink = IOrderRouter(sink_);
        coreWriter = ICoreWriter(coreWriter_);
        orderBackend = sink.backend();
        emit BackendAccepted(orderBackend);
    }

    receive() external payable {}

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// Owner lane: any call from the vault, for example Rules, Permission, FeeEscrow, Slicer
    /// or an ERC20 transfer back to the owner. Reverts bubble up unchanged.
    function exec(address target, uint256 value, bytes calldata data) external onlyOwner returns (bytes memory out) {
        bool ok;
        (ok, out) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(out, 32), mload(out))
            }
        }
        emit Executed(target, value, data);
    }

    /// Owner lane: any raw HyperCore action on the vault's account, for example a USD class
    /// transfer or a spot send back to the owner.
    function coreAction(bytes calldata action) external onlyOwner {
        coreWriter.sendRawAction(action);
        emit CoreAction(action);
    }

    /// Owner opt-in to the backend the OrderSink router points at now. Until then, orders from
    /// a newly swapped backend are refused and the old backend stops being reachable through
    /// the router, so the vault simply stops receiving automated orders.
    function acceptBackend() external onlyOwner {
        orderBackend = sink.backend();
        emit BackendAccepted(orderBackend);
    }

    /// Vexlon lane: one IOC limit order, only from the backend this vault trusts.
    function placeOrder(uint32 asset, bool isBuy, uint64 limitPx, uint64 sz, bool reduceOnly, uint128 cloid) external {
        if (msg.sender != orderBackend) revert NotOrderBackend();
        coreWriter.sendRawAction(
            abi.encodePacked(LIMIT_ORDER_HEADER, abi.encode(asset, isBuy, limitPx, sz, reduceOnly, TIF_IOC, cloid))
        );
        emit OrderPlaced(asset, isBuy, limitPx, sz, reduceOnly, cloid);
    }
}

/// Deploys one vault per owner at a deterministic address.
contract VaultFactory {
    address public immutable sink;
    address public immutable coreWriter;

    mapping(address => address) public vaultOf;
    mapping(address => bool) public isVault;

    event VaultCreated(address indexed owner, address indexed vault);

    error VaultExists(address vault);
    error ZeroAddress();

    constructor(address sink_, address coreWriter_) {
        if (sink_ == address(0) || coreWriter_ == address(0)) revert ZeroAddress();
        sink = sink_;
        coreWriter = coreWriter_;
    }

    function create() external returns (address v) {
        if (vaultOf[msg.sender] != address(0)) revert VaultExists(vaultOf[msg.sender]);
        v = address(new VexlonVault{salt: bytes32(uint256(uint160(msg.sender)))}(msg.sender, sink, coreWriter));
        vaultOf[msg.sender] = v;
        isVault[v] = true;
        emit VaultCreated(msg.sender, v);
    }

    /// Address the owner's vault has or will have.
    function predict(address owner_) external view returns (address) {
        bytes32 h = keccak256(
            abi.encodePacked(
                bytes1(0xff),
                address(this),
                bytes32(uint256(uint160(owner_))),
                keccak256(abi.encodePacked(type(VexlonVault).creationCode, abi.encode(owner_, sink, coreWriter)))
            )
        );
        return address(uint160(uint256(h)));
    }
}
