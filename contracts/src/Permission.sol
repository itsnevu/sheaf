// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// Which keeper agents may trigger which actions for a user. Scopes are Act.* bits.
/// An agent can only trigger alert, trim or flatten slices. Nothing in Vexlon can move funds.
contract Permission {
    struct Grant {
        uint8 scopes;
        uint64 expiry; // 0 = no expiry
    }

    uint256 public constant MAX_AGENTS = 8;

    mapping(address => mapping(address => Grant)) internal _grants;
    mapping(address => address[]) internal _agents;

    event AgentGranted(address indexed user, address indexed agent, uint8 scopes, uint64 expiry);
    event AgentRevoked(address indexed user, address indexed agent);

    error TooManyAgents();
    error BadScopes();

    function grant(address agent, uint8 scopes, uint64 expiry) external {
        if (scopes == 0 || scopes > 31 || agent == address(0) || agent == msg.sender) revert BadScopes();
        if (_grants[msg.sender][agent].scopes == 0) {
            if (_agents[msg.sender].length >= MAX_AGENTS) revert TooManyAgents();
            _agents[msg.sender].push(agent);
        }
        _grants[msg.sender][agent] = Grant(scopes, expiry);
        emit AgentGranted(msg.sender, agent, scopes, expiry);
    }

    /// Always instant: removing a keeper only ever reduces what can happen.
    function revoke(address agent) external {
        delete _grants[msg.sender][agent];
        address[] storage list = _agents[msg.sender];
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == agent) {
                list[i] = list[list.length - 1];
                list.pop();
                break;
            }
        }
        emit AgentRevoked(msg.sender, agent);
    }

    function isAllowed(address user, address agent, uint8 scope) external view returns (bool) {
        if (agent == user) return true;
        Grant memory g = _grants[user][agent];
        if (g.expiry != 0 && block.timestamp > g.expiry) return false;
        return scope != 0 && g.scopes & scope == scope;
    }

    function grantOf(address user, address agent) external view returns (Grant memory) {
        return _grants[user][agent];
    }

    function agentsOf(address user) external view returns (address[] memory) {
        return _agents[user];
    }
}
