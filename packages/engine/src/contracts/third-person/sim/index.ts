// display-engine/contracts/third-person/sim: what the simulation code of any third-person module shares: the names, the
// shape of a module, and the scripted player that plays one (docs/design/E23-contract-trial.md).

export * from './names.ts';
export { ThirdPersonBot, type TpsBotOptions, type TpsBotSend, type TpsBotState } from './bot.ts';
