let context: AudioContext | undefined;
let paused = false;
let resumeAudio = false;

interface Cue {
  run: () => void;
  remaining: number;
  due: number;
  timer?: number;
}

const cues = new Set<Cue>();

export function getGameAudio(): AudioContext {
  context ??= new AudioContext();
  return context;
}

function arm(cue: Cue) {
  cue.due = performance.now() + cue.remaining;
  cue.timer = window.setTimeout(() => {
    if (!paused && cues.delete(cue)) cue.run();
  }, cue.remaining);
}

export function scheduleCue(run: () => void, delay: number) {
  const cue: Cue = { run, remaining: delay, due: 0 };
  cues.add(cue);
  if (!paused) arm(cue);
  return () => {
    clearTimeout(cue.timer);
    cues.delete(cue);
  };
}

export function pauseGameAudio(value: boolean) {
  if (value === paused) return;
  paused = value;
  if (paused) {
    resumeAudio = context?.state === 'running';
    if (resumeAudio) void context?.suspend().catch(() => {});
    for (const cue of cues) {
      clearTimeout(cue.timer);
      cue.remaining = Math.max(0, cue.due - performance.now());
    }
  } else {
    if (resumeAudio) void context?.resume().catch(() => {});
    for (const cue of cues) arm(cue);
  }
}
