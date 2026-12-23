// display-engine/listen: the page on which a person hears a game's generated sounds and tunes, sees what can be measured
// about them, and approves them (docs/design/E20-listening-page.md). The content plugin serves and builds it; a game does not
// import it.

export { startListening, type ListeningPage, type ListeningOptions, type ListeningState } from './page.ts';
export { peaks, spectrum, mix, frequencyAt, heightOf } from './picture.ts';
