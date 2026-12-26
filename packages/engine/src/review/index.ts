// display-engine/review: the page on which a person sees and hears a game's assets, compares each with the version last approved, and approves
// it (docs/design/E26-review-page.md). The content plugin serves and builds it; a game does not import it. `definePictures`, with which a game hands over
// the pictures it paints, is in `display-engine/content/node`.

export { startReview, type ReviewPage, type ReviewOptions, type ReviewState } from './page.ts';
export {
  ASSET_TYPES, APPROVAL_FILES, stateOf, applyAnswer, alreadyHolds, answersText, parseAnswers, approvalsText, parseApprovals, noApprovals, approvalWarnings,
  isSound, type AssetType, type ReviewItem, type Approval, type Remark, type Entry, type Approvals, type Answer, type ItemState,
} from './approvals.ts';
export {
  ART_TYPES, artKey, artChanges, diffPixels, hashPixels, filesOf, type ArtType, type ArtItem, type ArtView, type KeptArt, type KeptViews, type KeptFile,
  type KeptRecipe, type Picture, type Pixels,
} from './art.ts';
export { briefsOf, briefProblems, briefWarnings, type Brief, type Briefed } from './brief.ts';
export { peaks, spectrum, mix, frequencyAt, heightOf } from './sound-picture.ts';
