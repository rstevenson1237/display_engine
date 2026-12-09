// Names for controls on the controls screen (docs/design/E8-ui-and-flow.md section 2.3). Key names are the same in
// every language here; they are marked raw so the language check skips them.

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

/** A short label for a control name from input.kdl: `KeyW` is `W`, `Digit1` is `1`, `Mouse0` is `M1`. */
export function controlLabel(control: string): string {
  if (ARROWS[control] !== undefined) return ARROWS[control];
  if (/^Key[A-Z]$/.test(control)) return control.slice(3);
  if (/^Digit[0-9]$/.test(control)) return control.slice(5);
  if (/^Numpad[0-9]$/.test(control)) return `Num ${control.slice(6)}`;
  const mouse = /^Mouse([0-9])$/.exec(control);
  if (mouse !== null) return `M${Number(mouse[1]) + 1}`;
  return control.replace(/([a-z])([A-Z])/g, '$1 $2');
}
