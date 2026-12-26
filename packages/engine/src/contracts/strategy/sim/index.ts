// display-engine/contracts/strategy/sim: what the simulation code of any strategy module shares: the names, the shape of a
// module, and the scripted player that plays one (docs/design/E29-strategy-contract.md).

export * from './names.ts';
export { StrategyBot, type StrategyBotOptions, type StrategyBotSend } from './bot.ts';
