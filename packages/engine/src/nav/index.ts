// display-engine/nav: grid pathfinding with A*, flow fields, moving obstacles and navigation meshes through Recast,
// and the agents that walk them (docs/design/E10-navigation-and-ai.md).

export {
  NavGridArea, NavMeshArea, NavAgent, NavObstacle, NavSettingsKind, NavArrived, NavFailed, NAV_COMPONENTS, NAV_EVENTS,
  NAV_KINDS,
} from './components.ts';
export { NavGrid, DX, DZ, type GridPoint } from './grid.ts';
export { FlowField, FlowCache } from './flow.ts';
export { MeshNav, loadRecast, type MeshPath } from './mesh.ts';
export { solids, bakeGrid, meshGeometry, type Solid, type BakeContext } from './bake.ts';
export {
  navPlugin, navContent, navOf, NavRef, NavVersions, NavState, setGoal, stopAgent, arrive, NavGoalAction, navBakeSystem,
  navObstacleSystem, navPlanSystem, navFollowSystem, navMoveSystem, navDebugSystem, type NavPlugin, type NavHost,
  type NavLineSink,
} from './plugin.ts';
