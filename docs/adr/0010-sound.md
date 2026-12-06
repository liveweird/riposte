# ADR 0010 — Sound: a synthesised soundscape on the inferred events

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

Milestone 4b gave the game eyes (3D scene, particles, shake, score pop); it
was silent. Sound is the remaining juice axis, and the question is how to add
it without growing the contract or the repo's dependency surface.

## Decision

- **Fully synthesised, no assets.** Every sound is an oscillator shaped by
  the Web Audio API — no audio files in the repo, no new dependencies, and the
  container image stays code-only.
- **One voice per derived event.** The soundscape rides the renderer's existing
  `deriveEvents` inference (ADR 0009): the renderer hands the events it
  already computed to a listener, and the audio engine plays them. There is
  one snapshot-diff, not two.
- **A `serve` event joins the inference.** The ball leaves rest only on a
  serve, so rest → motion is exact; the opening serve and every serve after a
  point now sound. The serve has no visual juice (the ball is already centred;
  the trail fades naturally during the hold).
- **Pure mapping, thin shell.** `voices.ts` maps event kinds to voice data
  (waveform, frequency, glide, duration, gain) as pure, exhaustive,
  unit-tested code; `engine.ts` schedules the oscillators and is the untested
  shell, mirroring the renderer's tested-logic/untested-GL split.
- **Mute persists; the first gesture unlocks audio.** Browsers only allow
  sound after a user gesture, so the first click or keypress creates the audio
  context; a Sound toggle in the controls persists the preference in
  `localStorage`.

## Consequences

**Positive**

- Zero contract, sim, or server change: the drift check and smoke test stay
  valid, and sound works in every mode through the one draw path.
- The voice mapping is unit-tested (every kind soundable, kinds audibly
  distinct); only the oscillator scheduling is untested.
- No binary assets: the repo and image stay code-only.

**Negative / accepted costs**

- The engine shell is untested (it needs a live `AudioContext`); its logic is
  delegated to the tested mapping.
- The opening serve of a *hotseat* match is silent: the local session starts
  the ball before the first rendered frame, so there is no rest → motion
  transition to infer. Every serve within a match sounds; online matches hear
  the opening serve too.
- Synthesised voices are functional, not produced; the tuning constants are
  starting points for the ear.

## Alternatives considered

- **Asset files (samples):** richer possible sound, but binary files in a
  code-only repo, licensing surface, and a bigger image — for four effects.
  Rejected.
- **Sim-emitted sound events:** exact triggers, but it puts presentation into
  the pure core and grows the contract — the same rejection as ADR 0009.
- **A third-party audio library (Howler etc.):** a dependency to schedule four
  oscillators. Rejected.