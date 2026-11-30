// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Test-only stand-ins for HyperCore read precompiles in the L1Read layout, etched at the
/// candidate addresses so HealthSourceReal runs its real code path.
contract PositionPc {
    mapping(bytes32 => bytes) public out;

    function set(address user, uint16 perp, int64 szi, uint64 entryNtl, int64 isoRaw, uint32 lev, bool iso) external {
        out[keccak256(abi.encode(user, perp))] = abi.encode(szi, entryNtl, isoRaw, lev, iso);
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        (address user, uint16 perp) = abi.decode(input, (address, uint16));
        bytes memory o = out[keccak256(abi.encode(user, perp))];
        return o.length == 0 ? abi.encode(int64(0), uint64(0), int64(0), uint32(0), false) : o;
    }
}

contract MarkPc {
    mapping(uint32 => uint64) public px;

    function set(uint32 perp, uint64 v) external {
        px[perp] = v;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        return abi.encode(px[abi.decode(input, (uint32))]);
    }
}

contract PerpInfoPc {
    struct Info {
        string coin;
        uint32 marginTableId;
        uint8 szDecimals;
        uint8 maxLeverage;
        bool onlyIsolated;
    }

    mapping(uint32 => uint8) public szd;
    mapping(uint32 => uint8) public maxLev;

    function set(uint32 perp, uint8 szDecimals, uint8 maxLeverage) external {
        szd[perp] = szDecimals;
        maxLev[perp] = maxLeverage;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        uint32 perp = abi.decode(input, (uint32));
        return abi.encode(Info("X", 0, szd[perp], maxLev[perp], false));
    }
}

contract MarginPc {
    mapping(address => bytes) public out;

    function set(address user, int64 av, uint64 used, uint64 ntlPos, int64 raw) external {
        out[user] = abi.encode(av, used, ntlPos, raw);
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        (, address user) = abi.decode(input, (uint32, address));
        return out[user];
    }
}

/// Stand-in for HyperEVM's CoreWriter: records the caller, whose HyperCore account the
/// action would run on.
contract CoreWriterRecorder {
    address public lastAccount;
    bytes public lastAction;
    uint256 public calls;

    function sendRawAction(bytes calldata action) external {
        lastAccount = msg.sender;
        lastAction = action;
        calls++;
    }
}
