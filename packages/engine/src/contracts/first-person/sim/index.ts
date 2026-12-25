// display-engine/contracts/first-person/sim: what the simulation code of any first-person module shares: the names, the
// shape of a module, and the scripted player that plays one (docs/design/E28-first-person-contract.md).

export * from './names.ts';
export { FirstPersonBot, type BotSend, type BotState, type FpsBotOptions } from './bot.ts';
