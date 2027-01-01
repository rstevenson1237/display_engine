// display-engine/contracts/fps-player/sim: what the simulation code of any first-person player module shares: the names, the
// shape of a module, and the scripted player that plays one (docs/design/E33-first-person-modules.md).

export * from './names.ts';
export { FirstPersonBot, type BotSend, type BotState, type FpsBotOptions } from './bot.ts';
