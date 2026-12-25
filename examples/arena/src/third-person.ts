// Which third-person module the arena plays on. The game knows it only through the contract
// (display-engine/contracts/third-person), so another one that follows the contract goes in by changing this line and
// the one in third-person-view.ts (docs/design/E23-contract-trial.md).

export { kitTpsModule as thirdPerson } from 'display-engine/kit-tps/sim';
