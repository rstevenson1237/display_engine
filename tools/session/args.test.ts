import { describe, expect, it } from 'vitest';
import { parseCommand, UsageError } from './args.ts';

describe('parseCommand', () => {
  it('shows help with no command', () => {
    expect(parseCommand([])).toEqual({ name: 'help' });
    expect(parseCommand(['--help'])).toEqual({ name: 'help' });
  });

  it('reads screenshot with its defaults', () => {
    expect(parseCommand(['screenshot', 'smoke'])).toEqual({
      name: 'screenshot', example: 'smoke', out: '.session/smoke.png', width: 960, height: 600, build: true,
    });
  });

  it('reads screenshot options', () => {
    expect(parseCommand(['screenshot', 'smoke', '--out', 'a.png', '--width', '320', '--height', '200', '--no-build']))
      .toMatchObject({ out: 'a.png', width: 320, height: 200, build: false });
  });

  it('reads content', () => {
    expect(parseCommand(['content'])).toEqual({ name: 'content', build: false });
    expect(parseCommand(['content', '--build'])).toEqual({ name: 'content', build: true });
  });

  it('reads bench', () => {
    expect(parseCommand(['bench'])).toEqual({ name: 'bench', frames: undefined, build: true });
    expect(parseCommand(['bench', '--frames', '30', '--no-build'])).toEqual({ name: 'bench', frames: 30, build: false });
    expect(() => parseCommand(['bench', '--frames', '0'])).toThrow(UsageError);
  });

  it('reads replay', () => {
    expect(parseCommand(['replay', 'x.json'])).toEqual({ name: 'replay', bundle: 'x.json', example: undefined });
    expect(parseCommand(['replay', 'x.json', '--example', 'crypt'])).toEqual({ name: 'replay', bundle: 'x.json', example: 'crypt' });
    expect(() => parseCommand(['replay'])).toThrow(UsageError);
  });

  it('reads checks', () => {
    expect(parseCommand(['checks'])).toEqual({ name: 'checks', skipAccept: false });
    expect(parseCommand(['checks', '--skip-accept'])).toEqual({ name: 'checks', skipAccept: true });
  });

  it('rejects mistakes with a message that says what to do', () => {
    expect(() => parseCommand(['shot'])).toThrow(UsageError);
    expect(() => parseCommand(['screenshot'])).toThrow('takes 1 argument, got 0');
    expect(() => parseCommand(['screenshot', 'smoke', '--width=-3'])).toThrow('--width must be a whole number');
    expect(() => parseCommand(['screenshot', 'smoke', '--width', 'wide'])).toThrow('--width must be a whole number');
    expect(() => parseCommand(['screenshot', 'smoke', '--colour'])).toThrow(UsageError);
  });
});
