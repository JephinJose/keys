# Hardware checklist

## Before the first gig

Don't use Keys on stage until every line here is ticked, on the device and link you will use.
The numbers point to the full tests below.

| | Must be true | Tests |
|---|---|---|
| [ ] | It connects, and follows the piano when you press its buttons | A1 to A3, B1 to B3 |
| [ ] | Every preset you will use lights up and sounds right, also while you hold a chord | H1 to H9, J1 |
| [ ] | After switching the piano off and on, it reconnects by itself | J6 |
| [ ] | After a force-close, it comes back to the same song | J5 |
| [ ] | Panic works, and stray touches do nothing | J7, J8 |
| [ ] | The screen stays on for the length of a set | J4 |
| [ ] | Your pedal steps once per press | J3 |
| [ ] | You have played one full rehearsal with it | J10 |
| [ ] | Only if you use hidden sounds: no late notes, no hanging notes | C1, K1, K4, K5, K6, K8 |
| [ ] | The piano no longer switches itself off after 30 minutes | L1 |

If you only have five minutes, do J1, J6 and K5: those are the ones the simulated piano is least sure about.

## Full checklist

Run this on the real FP-30. Tick a box or write what happened instead.

**When you finish each link, open Utilities, Settings, Lab, Overview and tap Copy report.** Paste the reports back.
Do this before closing or reloading Keys: the report is not saved.

App: https://jephinjose.github.io/keys/
Full screen in MIDIWeb: `midiweb://open-url?url=https%3A%2F%2Fjephinjose.github.io%2Fkeys%2F&fullscreen=1`

If the piano ever stays silent, switch it off and on again.

## Results so far

2026-12-14, Chrome on a Mac over USB, version 5df3a0f: connected as "Roland Digital Piano", exact FP-30 identity, SysEx on,
round trip 1.8 ms median and 4.1 ms worst, every send gap 18 of 18, Local Control works, GS sounds work.
Version f41d3ae: transpose from the app moves the hidden sounds, but the FP-30 does not move its own. Since then, Keys plays the
hidden twin of a built-in sound while transpose is not 0 (N5 and N8).
2026-12-22, iPhone over USB, version 50ea19e: WAV files named R068_001.wav and on play from a stick. The play/stop switch (01000505)
stops them, and the piano says whether one plays. Writing 01000103 = 0 does not stop them, the position stays at 1, and the song number is
0 0 0 for every song. Previous (0100050A) and Next (0100050B) did nothing, but were only sent while no song played.
2026-12-22, iPhone over USB, version 6fd6a83: the switch also starts them, 0.6 to 0.8 s before the player taps. Next and Previous choose a
song while none plays, and only stop a playing one. Writing the song number does nothing. From the piano: the songs go round in a loop.
Files named R068_00N take place N; other names work too and come after them. The hidden `._` files that iPhone and Mac add seem to take places
too, and are silent. A WAV of 48 kHz and 24-bit takes a place but does not play.
2026-12-22, version 7bc7a92: without C♯7 first, the switch plays the recording in the piano's own memory instead of the stick.
2026-12-22, iPhone, Songs page: switching between songs 1 and 4 many times always played the right one, so 0.4 s between steps is
enough. A song stops at its end, and the piano does not go on to the next.
Still open: the live state table, and most of the rest on iPhone and iPad.

## Before you start

- Close Roland's Piano Partner 2 completely (swipe it away).
- Bluetooth: hold FUNCTION and press the lowest A (A0) to turn it on, then FUNCTION and the lowest B (B0) to choose MIDI.
- Set the volume low. Some GS sounds are louder than the piano's own.

## A. Connect

| # | Do this | Expected | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|
| A1 | Open Keys | The connect screen appears | [ ] | [ ] | [ ] |
| A2 | Tap Connect. In MIDIWeb, if the piano isn't found, tap "Connect piano over Bluetooth" and pick it | Ready, with the piano's current sound | [ ] | [ ] | [ ] |
| A3 | Lab, Overview | SysEx: on. Identity ends in "(FP-30)" | [ ] | [ ] | [ ] |

If the piano is missing but another device name is listed, tap that name and write it down here:

## B. Live state

Open Lab, Live state.

| # | Do this on the piano | Expected | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|
| B1 | Change the tone | `tone` changes at once | [ ] | [ ] | [ ] |
| B2 | Change the volume | `masterVolume` follows | [ ] | [ ] | [ ] |
| B3 | Turn on Split, then Dual | `keyboardMode` follows | [ ] | [ ] | [ ] |
| B4 | Change ambience, brilliance and key touch | Each row follows | [ ] | [ ] | [ ] |
| B5 | Set transpose to +2, then back to 0 | +2 shows. 0 may not show: known quirk | [ ] | [ ] | [ ] |

## C. Timing

Don't play during these.

| # | Do this | Expected | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|
| C1 | Timing, Measure round trip | Numbers and a verdict, nothing lost | [ ] | [ ] | [ ] |
| C2 | Test send gaps | 18 of 18 on at least one row, no warning about your settings | [ ] | [ ] | [ ] |

## D. Local Control and hidden sounds

| # | Do this | Expected | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|
| D1 | Local Control, Start the test, keep playing | Silent for 8 seconds, then back | [ ] | [ ] | [ ] |
| D2 | GS sounds, Wurly 200, play | You hear a Wurlitzer, and no piano under it | [ ] | [ ] | [ ] |
| D3 | Play fast, use the pedal | No hanging notes. Note how the delay feels: | [ ] | [ ] | [ ] |
| D4 | While a GS sound is on, go to the Home Screen | The piano plays its own sound again | [ ] | [ ] | [ ] |

## E. Things that go wrong on stage

| # | Do this | Expected | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|
| E1 | Switch the piano off, wait 10 seconds, switch it on | Keys returns to Ready without a tap. In MIDIWeb over Bluetooth, note it if you must pair again | [ ] | [ ] | [ ] |
| E2 | Pull the cable and plug it back in | Reconnects by itself | n/a | [ ] | n/a |
| E3 | Close Keys, turn on airplane mode, turn Bluetooth back on, open Keys | Keys opens and connects | [ ] | [ ] | [ ] |

## F. One open question for presets

Choose Dual on the piano with two tones from **different** groups. In Lab, Live state, check `tone` and `dualTone2`.

- [ ] Both rows match the piano

Two tones from the same group are tested in H5.

## H. Presets (M2)

| # | Do this | Expected | Mac USB | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|---|
| H1 | Set up a Split on the piano, go back to the presets and tap Save as preset, name it | The summary matches the piano | [ ] | [ ] | [ ] | [ ] |
| H2 | Change tone, mode and transpose on the piano, then tap the preset | The pad lights up with "On the piano", and it sounds right | [ ] | [ ] | [ ] | [ ] |
| H3 | Look at the time shown | Under 1 s with a cable, under 2 s over Bluetooth | [ ] | [ ] | [ ] | [ ] |
| H4 | Tap the preset, then change a tone on the piano | "Changed on the piano: tone" | [ ] | [ ] | [ ] | [ ] |
| H5 | New, Empty: Two together, main sound Strings 1, second sound Choir 1 | You hear both. Write down whether it says On the piano or Partly applied | [ ] | [ ] | [ ] | [ ] |
| H6 | Tap three presets quickly one after another | The piano ends on the last one, and only its pad is lit | [ ] | [ ] | [ ] | [ ] |
| H7 | Hold a chord and tap a preset | Write down what happens to the sound | [ ] | [ ] | [ ] | [ ] |
| H8 | Close Keys completely and open it again | All presets are still there | [ ] | [ ] | [ ] | [ ] |
| H9 | Utilities, Settings, Export backup, then Import backup with that file | The file can be saved and opened again | [ ] | [ ] | [ ] | [ ] |

The Lab report now lists your last 20 recalls with times, so one report at the end is enough.

## J. Stage (M3)

Make at least four presets that sound clearly different. Tap the first one, then Stage.

| # | Do this | Expected | Mac USB | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|---|
| J1 | Tap Next through all the presets | Each song turns green, and it sounds right | [ ] | [ ] | [ ] | [ ] |
| J2 | Look at the top left | Ready, with USB or Bluetooth. Write it down if it says MIDI | [ ] | [ ] | [ ] | [ ] |
| J3 | Step with your page-turner pedal, next and back | One step per press. If nothing happens in MIDIWeb, turn off Musical Typing | [ ] | [ ] | [ ] | [ ] |
| J4 | Leave the device alone for 10 minutes in Stage view | The screen stays on, or Keys shows the Auto-Lock tip | n/a | [ ] | [ ] | [ ] |
| J5 | Reload or force-close Keys in the middle of the list, then open it | Same song, reconnects, and the sound does not change. Write it down if it needs a tap | [ ] | [ ] | [ ] | [ ] |
| J6 | Switch the piano off, tap Next twice, switch it on | It reconnects and the new song goes out by itself | [ ] | [ ] | [ ] | [ ] |
| J7 | Hold a chord with the pedal down, then hold Panic | Sound stops. Write it down if the piano's own sound keeps ringing | [ ] | [ ] | [ ] | [ ] |
| J8 | Brush over Panic with your hand | Nothing happens | [ ] | [ ] | [ ] | [ ] |
| J9 | In Utilities, Settings, choose the highest key as the Next key, then press it in Stage view | Steps to the next song. The note sounds too | [ ] | [ ] | [ ] | [ ] |
| J10 | Play a full rehearsal with it | Write down anything that made you look twice | [ ] | [ ] | [ ] | [ ] |

## K. Hidden sounds (M4)

Use a USB cable first. Repeat over Bluetooth only if Lab, Timing says the link is fast enough.
New, then pick Wurly 200 (E-piano, with the USB sign). It plays straight away.

| # | Do this | Expected | Mac USB | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|---|
| K1 | Play normally for a minute, loud and soft | Only the hidden sound, no double notes, no late feeling | [ ] | [ ] | [ ] | [ ] |
| K2 | Make a split with three layers on each side, then choose a different sound for each | Every layer sounds. Write down any that stays silent or has the wrong sound | [ ] | [ ] | [ ] | [ ] |
| K3 | Use a drum kit on the left side | Drums, not a pitched sound | [ ] | [ ] | [ ] | [ ] |
| K4 | In Stage view, hold a chord on one hidden sound and step to another | The chord keeps its old sound until you let go. New notes have the new sound | [ ] | [ ] | [ ] | [ ] |
| K5 | Hold a chord on a **normal** preset, step to a hidden one, keep holding for 5 seconds, let go | It switches after about 2 seconds. **Write down if the old chord keeps ringing.** If it does, does Panic stop it? | [ ] | [ ] | [ ] | [ ] |
| K6 | On a **normal** preset, play a chord with the damper pedal down, let go of the keys but keep the pedal down, step to a hidden one, lift the pedal after 3 seconds | It switches at once. The old chord stops when you lift the pedal. **Write down if it keeps ringing**: then the piano's own sound does not hear the pedal from the app | [ ] | [ ] | [ ] | [ ] |
| K7 | While a hidden sound plays, go to another app, then come back | The piano has its own sound while you are away. The hidden sound returns by itself on the main screen and in Stage view | n/a | [ ] | [ ] | [ ] |
| K8 | While holding a note, pull the cable or switch Bluetooth off, then reconnect | No note hangs after reconnecting, and the hidden sound returns by itself in Stage view. Write down whether the keys are silent while the link is down | [ ] | [ ] | [ ] | [ ] |
| K9 | Force-close the browser while a hidden sound plays | Write down if the piano stays silent. Opening Keys or FUNCTION + the lowest F should fix it | [ ] | [ ] | [ ] | [ ] |
| K10 | Half-pedal and repeated notes on a hidden piano sound | Feels right. Write down anything odd | [ ] | [ ] | [ ] | [ ] |
| K11 | Change reverb type while playing | You hear a difference | [ ] | [ ] | [ ] | [ ] |

## L. Effects, intro and help (M5)

| # | Do this | Expected | Mac USB | MIDIWeb Bluetooth | MIDIWeb USB | Bluefy |
|---|---|---|---|---|---|---|
| L1 | Hold FUNCTION and press the highest key. Leave the piano alone for 35 minutes | It stays on. Switch it off and on: write down if you have to do this again each time | [ ] | n/a | n/a | n/a |
| L2 | On an organ sound, choose Effect: Rotary speaker, then change the speed to Fast | You hear it spin, and speed up | [ ] | [ ] | [ ] | [ ] |
| L3 | Try the other four effects, at each speed | Each is audible, nothing is far too loud | [ ] | [ ] | [ ] | [ ] |
| L4 | Add a second layer and switch off "Uses the rotary speaker" on it | Only the first sound spins | [ ] | [ ] | [ ] | [ ] |
| L5 | Go from a preset with an effect to one without, then back to a normal preset | No trace of the effect. The piano's own sound is the same as before | [ ] | [ ] | [ ] | [ ] |
| L6 | Open Keys for the first time on a device | Three short steps lead to the connect screen | [ ] | [ ] | [ ] | [ ] |
| L7 | Try each FUNCTION key listed in Help, except Bluetooth off if you are using Bluetooth | Each does what Help says | [ ] | n/a | n/a | n/a |
| L8 | On Home, tap the speaker. Hold FUNCTION and press the highest F♯, then the highest F, with headphones in | Each time the sheet says which one is set, without closing it. Write down if it only changes after closing and opening it again | [ ] | [ ] | [ ] | [ ] |
| L9 | Choose E-Piano on the piano, then tap a hidden-sound preset | No tone button is lit, and the hidden sound plays | [ ] | [ ] | [ ] | [ ] |
| L10 | From there, tap a built-in preset; then a hidden one again and hold Panic | The built-in preset's button lights up. After Panic, E.Piano is lit and the keys play E-Piano | [ ] | [ ] | [ ] | [ ] |
| L11 | Play a hidden preset and press the Piano button on the piano | Piano lights up and plays its last piano tone, and the app lets go of the keys | [ ] | [ ] | [ ] | [ ] |
| L12 | Transpose +2, then tap a built-in preset | Its button stays lit, and it sounds two semitones up | [ ] | [ ] | [ ] | [ ] |

## G. Optional: unverified addresses

Lab, Addresses. Tap Start fresh, change one thing on the piano (for example metronome volume), tap Read again,
then Add to report. Useful ones: metronome volume, metronome tone, and headphones 3D ambience.

### WAV files on a USB stick

Can Keys run the WAV files on a stick in the piano? Formatting erases the stick, so use an empty one.

1. Format the stick on the piano (manual, page 6).
2. If the piano holds a recording you want to keep, save it to another stick: hold FUNCTION and press the play button.
3. On a computer, put three WAV files on it, 44.1 kHz and 16-bit, not in folders. Name them `R068_001.wav`, `R068_002.wav` and
   `R068_003.wav`: other names play too, but lose their place when a file is added. Pick songs that start straight away.
4. Put the stick in the USB MEMORY port, then hold the play button and press C♯7.

| # | Do this | You should see or hear | USB Mac | USB iOS | Bluetooth iOS |
|---|---|---|---|---|---|
| G1 | Play all three songs from the piano | They play in the order of their numbers. **Write down if not** | [ ] | [ ] | [ ] |
| G2 | Lab, Addresses, Start the WAV test. Start Song 2 from the piano as it asks, then leave the piano alone | It stops and starts the song by itself | [ ] | [ ] | [ ] |
| G3 | Tap the song you hear after each command, and tap at the first sound when it times the start | It ends with "Done." and the song is stopped. **Copy the report from Lab, Overview: it says if Next, Previous and the song number work** | [ ] | [ ] | [ ] |
| G4 | Songs: add four titles, start a song on the piano, tap the one you hear, then tap song 4 and song 1 in turn, ten times | The right song plays each time. **If not, the piano misses quick steps: write down which song played** | [ ] | [x] | [ ] |
| G5 | Pause a song halfway in Songs, wait, and tap Play | It goes on where it was | [ ] | [x] | [ ] |
| G6 | Let a song play to its end with Songs open | It says Stopped within two seconds. **Write down if the piano goes on to the next song** | [ ] | [x] | [ ] |
| G7 | Switch the piano off and on, open Songs, then hold play and press C♯7 as it asks | It plays a song from the stick, and Songs plays nothing before you tap the one you hear | [ ] | [ ] | [ ] |
| G8 | Play the recording in the piano's memory (just press play after switching on). Lab, Addresses, Start the WAV test, tap Song 2 plays, then stop the test | **Copy line 1 of the log.** If the song number is not 0 0 0, Keys can tell the recording from the stick | [ ] | [ ] | [ ] |
| G9 | On the iPhone, with the stick in it: Songs, Edit list, Add a song, Choose file, pick an MP3 or M4A, then Save and choose the stick. Put the stick in the piano and play it | Keys saves R068_00N.wav, and the piano plays the whole song at the right speed and pitch. **Write down if the share sheet does not open** | n/a | [x] | [ ] |
| G10 | Tap Stop halfway through a song, wait until it says Stopped, then tap Play. Do this for the first, a middle and the last song | The same song starts from its beginning. **Write down if it goes on where it was, or if another song plays** | [ ] | [ ] | [ ] |
| G11 | Put a track that speaks its own time on the stick and play it past 40 seconds. Lab, Addresses, Start the rewind test, and answer its eight steps | Rewind, forward and back to start all move the song, playing or paused | [ ] | [x] | [ ] |
| G12 | Play that track in Songs. Tap Forward once and note the times spoken before and after, do it three times, then the same with Rewind. Then hold Forward for five seconds | It moves on while held and plays on when let go. **Write down how many seconds one tap skips, and if it is always the same** | [ ] | [ ] | [ ] |
| G13 | Play a song that Keys made, from its start to its end, without rewind or forward | The playhead reaches the right end within two seconds of the song's end | [ ] | [ ] | [ ] |
| G14 | Play the "Time check" track, made by Keys. Drag the playhead, tap Measure and wait. Then drag to five places, on and back, while it plays and while it is paused | Measuring ends within a minute and the song goes to the place. The time shown is within two seconds of the time spoken. **If not, copy the report from Lab, Overview: it has the numbers** | [ ] | [ ] | [ ] |

## M. Piano and organ pads

| # | Do this | You should see or hear | USB Mac | USB iOS | Bluetooth iOS |
|---|---|---|---|---|---|
| M1 | Add starter sounds, then tap all eight pads | Each pad lights up and sounds like its name | [ ] | [ ] | [ ] |
| M2 | Tap + under Organ and pick Full Stops. Play softly, then hard | The same loudness both ways | [ ] | [ ] | [ ] |
| M3 | Hold a chord on that organ and tap "Rotary: slow" (tap Rotary first) | The speaker speeds up and slows down, and the chord keeps sounding. Write down if the change is sudden | [ ] | [ ] | [ ] |
| M4 | Edit a piano preset and tap Transpose and Ambience while you play | You hear each change at once. Write down any gap or click | [ ] | [ ] | [ ] |
| M5 | Edit, Split, then slide your finger along the drawn keyboard | The split ends where you let go | [ ] | [ ] | [ ] |
| M6 | Tap a piano pad, then an organ pad, several times | The right sound every time, and no key stays silent | [ ] | [ ] | [ ] |

## N. The dashboard (transpose, tone and live keys)

| # | Do this | You should see or hear | USB Mac | USB iOS | Bluetooth iOS |
|---|---|---|---|---|---|
| N1 | Look at the top left after connecting with a cable | "Ready (USB)". Write down what it says if not, and the name under Utilities, Settings | [ ] | [ ] | n/a |
| N2 | Connect over Bluetooth and open New | Sounds with the USB sign are grey | n/a | n/a | [ ] |
| N3 | Play with transpose at 0, on a normal and on a hidden preset | Exactly the keys you press light up | [ ] | [ ] | [ ] |
| N4 | The same with transpose at +3 | The same keys light up. Write down if they are 3 keys off | [ ] | [ ] | [ ] |
| N5 | Set transpose to +2 in Keys, then tap several normal and hidden presets | All sound 2 higher, and it stays at +2. Normal ones need the cable | [ ] | [ ] | [ ] |
| N6 | Set transpose back to 0 on the piano itself, wait a few seconds | Keys shows 0 too | [ ] | [ ] | [ ] |
| N7 | Switch the piano off and on with transpose at +2 and a preset chosen | It comes back at +2 | [ ] | [ ] | [ ] |
| N8 | On Grand Piano 1, go from transpose 0 to +1 and back to 0 | Right key each time. Write down how different +1 sounds, and any gap | [ ] | [ ] | [ ] |
| N9 | Move the volume slider on a normal preset, then on a hidden one | **Write down if hidden sounds follow it** | [ ] | [ ] | [ ] |
| N10 | Tap Rotary on a built-in organ, then Off | It changes to the closest hidden organ and back. Write down how close they sound | [ ] | [ ] | [ ] |
| N11 | On a piano, tap Brilliance + past the end and try each suggestion, then the same with − | Each is brighter (or mellower) than the one before. Write down any in the wrong place | [ ] | [ ] | [ ] |
| N12 | On a hidden sound: brightness, then Low, Middle and High all the way both ways | Each is audible. Write down which sounds ignore brightness | [ ] | [ ] | [ ] |
| N13 | Attack and Release on strings, Reverb length on a piano | Each is audible | [ ] | [ ] | [ ] |
| N14 | Temperament: Meantone in C, play C major, then F♯ major | C is sweet, F♯ is sour | [ ] | [ ] | [ ] |
| N15 | After N11 to N13, tap a normal preset | No trace of the equalizer or the temperament | [ ] | [ ] | [ ] |
| N16 | Edit a piano, choose "Split, two on the right", play both hands | Two sounds on the right, another on the left | [ ] | [ ] | [ ] |

## P. Multi-split (experimental, under Utilities)

Use a USB cable.

| # | Do this | You should see or hear | USB Mac | USB iOS |
|---|---|---|---|---|
| P1 | Open Utilities, Multi-split, and play low, middle and high keys | Bass, e-piano and strings, each only on its own keys. No double notes, no late feeling | [ ] | [ ] |
| P2 | Split until there are four sections, add layers until there are six sounds, and play all of them | Every sound is heard. Write down any that stays silent | [ ] | [ ] |
| P3 | Hold a chord, then change a sound, an octave and a split point | The chord keeps its sound until you let go. New notes have the new one | [ ] | [ ] |
| P4 | Set transpose to +3 on Home, then open Multi-split | It sounds 3 higher. **Write down if the split points are 3 keys off** | [ ] | [ ] |
| P5 | Put the piano on Split, open Multi-split, then tap Stop | The piano has its own split again | [ ] | [ ] |
| P6 | While it plays: Panic, a tone button on the piano, Back, and another app | Each time the piano has its own sound at once, and no note hangs | [ ] | [ ] |
| P7 | Save it as a preset, then on Home tap its pad, set transpose to +3, and switch to other presets while holding a chord | It sounds 3 higher with the split points where they were. The chord keeps its sound until you let go | [ ] | [ ] |

## Q. Touch tone (experimental, under Utilities)

Use a USB cable. Set key touch to Medium first.

| # | Do this | You should see or hear | USB Mac | USB iOS |
|---|---|---|---|---|
| Q1 | Open Utilities, Touch tone, and play one key from very soft to very hard | The piano goes from mellow to bright. The white line in the graph shows each strike. **Write down the softest and hardest number you can reach** | [ ] | [ ] |
| Q2 | Play evenly, slowly getting louder through both points | No jump and no dip in loudness. **If there is one, write down at which number** | [ ] | [ ] |
| Q3 | Set Soft to brightness -6 and Hard to +6 | The difference is clear. If not, write that down: this sound may ignore brightness | [ ] | [ ] |
| Q4 | New, Strings and brass: play a soft chord, then a hard one | Strings alone, then strings with brass | [ ] | [ ] |
| Q5 | Hold a chord, then move a point and change a brightness | The chord keeps its sounds until you let go. Its brightness may change at once | [ ] | [ ] |
| Q6 | New, Bass and grand: play both sides soft and hard, with the pedal | Bass on the left, the grand changing with touch on the right. No note hangs | [ ] | [ ] |
| Q7 | Save it as a preset, tap its pad on Home, and set transpose to +3 | It sounds 3 higher and still follows your touch | [ ] | [ ] |
| Q8 | Open Lab, MIDI log. Hold a key, then press it harder | Expected: no new message. **If there is one, write it down**: the tone could then follow pressure too | [ ] | [ ] |
| Q9 | Set key touch to Fix, then open Touch tone | The page says that every strike counts the same | [ ] | [ ] |
