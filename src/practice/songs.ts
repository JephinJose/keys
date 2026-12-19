import { parseHand, sortNotes, type Difficulty, type Song } from './song';

/** All public domain: traditional tunes and composers who died long ago. */
const make = (id: string, title: string, composer: string, difficulty: Difficulty, bpm: number, beatsPerBar: number, right: string, left: string): Song => ({
  id, title, composer, difficulty, bpm, beatsPerBar,
  notes: sortNotes([...parseHand(right, 'R'), ...parseHand(left, 'L')]),
});

/** Bach, Prelude in C (BWV 846), bars 1–8: two bass notes, then the same rising figure twice per half bar. */
const PRELUDE = [
  ['C4', 'E4', 'G4', 'C5', 'E5'], ['C4', 'D4', 'A4', 'D5', 'F5'], ['B3', 'D4', 'G4', 'D5', 'F5'], ['C4', 'E4', 'G4', 'C5', 'E5'],
  ['C4', 'E4', 'A4', 'E5', 'A5'], ['C4', 'D4', 'F#4', 'A4', 'D5'], ['B3', 'D4', 'G4', 'D5', 'G5'], ['B3', 'C4', 'E4', 'G4', 'C5'],
];

export const SONGS: readonly Song[] = [
  make('mary', 'Mary Had a Little Lamb', 'Traditional', 'Easy', 100, 4,
    'E4:1 D4 C4 D4 E4 E4 E4:2 D4:1 D4 D4:2 E4:1 G4 G4:2 E4:1 D4 C4 D4 E4 E4 E4 E4 D4 D4 E4 D4 C4:4',
    'C3:4 C3 G2 C3 C3 C3 G2 C3'),
  make('jacques', 'Frère Jacques', 'Traditional', 'Easy', 100, 4,
    'C4:1 D4 E4 C4 C4 D4 E4 C4 E4 F4 G4:2 E4:1 F4 G4:2 G4:0.5 A4 G4 F4 E4:1 C4 G4:0.5 A4 G4 F4 E4:1 C4 C4 G3 C4:2 C4:1 G3 C4:2',
    'C3:4 C3 C3 C3 C3 C3 C3:2 G2 C3:4'),
  make('jingle', 'Jingle Bells (chorus)', 'James Lord Pierpont', 'Easy', 110, 4,
    'E4:1 E4 E4:2 E4:1 E4 E4:2 E4:1 G4 C4:1.5 D4:0.5 E4:4 F4:1 F4 F4:1.5 F4:0.5 F4:1 E4 E4 E4:0.5 E4 E4:1 D4 D4 E4 D4:2 G4 ' +
    'E4:1 E4 E4:2 E4:1 E4 E4:2 E4:1 G4 C4:1.5 D4:0.5 E4:4 F4:1 F4 F4:1.5 F4:0.5 F4:1 E4 E4 E4:0.5 E4 G4:1 G4 F4 D4 C4:4',
    'C3:4 C3 C3 C3 F2 C3 G2 G2 C3 C3 C3 C3 F2 C3 G2 C3'),
  make('gymnopedie', 'Gymnopédie No. 1 (opening)', 'Erik Satie', 'Medium', 72, 3,
    'r:12 r:1 F#5:1 A5 G5 F#5 C#5 B4 C#5 D5 A4:3 F#4:6',
    'G2:1 B3+D4+F#4:2 D2:1 A3+C#4+F#4:2 '.repeat(5)),
  make('nachtmusik', 'Eine kleine Nachtmusik (opening)', 'Wolfgang Amadeus Mozart', 'Medium', 120, 4,
    'G4:1 r:0.5 D4:0.5 G4:1 r:0.5 D4:0.5 G4:0.5 D4 G4 B4 D5:2 C5:1 r:0.5 A4:0.5 C5:1 r:0.5 A4:0.5 C5:0.5 A4 F#4 A4 D4:2',
    'G2:4 G2 D2 D2'),
  make('prelude', 'Prelude in C (opening)', 'Johann Sebastian Bach', 'Hard', 66, 4,
    PRELUDE.map(([, , x, y, z]) => `r:0.5 ${x}:0.25 ${y} ${z} ${x} ${y} ${z} `.repeat(2)).join(''),
    PRELUDE.map(([a, b]) => `${a}:0.25 ${b}:1.75 `.repeat(2)).join('')),
  make('twinkle', 'Twinkle Twinkle Little Star', 'Traditional', 'Easy', 90, 4,
    'C4:1 C4 G4 G4 A4 A4 G4:2 F4:1 F4 E4 E4 D4 D4 C4:2 G4:1 G4 F4 F4 E4 E4 D4:2 G4:1 G4 F4 F4 E4 E4 D4:2 ' +
    'C4:1 C4 G4 G4 A4 A4 G4:2 F4:1 F4 E4 E4 D4 D4 C4:2',
    'C3:4 F3:2 C3 F3 C3 G2 C3 C3 G2 C3 G2 C3 G2 C3 G2 C3:4 F3:2 C3 F3 C3 G2 C3'),
  make('ode', 'Ode to Joy', 'Ludwig van Beethoven', 'Easy', 100, 4,
    'E4:1 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:0.5 D4:2 E4:1 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:0.5 C4:2',
    'C3:4 G2 C3 G2 C3 G2 C3 G2:2 C3'),
  make('minuet', 'Minuet in G', 'Christian Petzold', 'Medium', 110, 3,
    'D5:1 G4:0.5 A4 B4 C5 D5:1 G4 G4 E5:1 C5:0.5 D5 E5 F#5 G5:1 G4 G4 C5:1 D5:0.5 C5 B4 A4 B4:1 C5:0.5 B4 A4 G4 F#4:1 G4:0.5 A4 B4 G4 A4:3',
    'G3+B3+D4:2 A3:1 B3:3 C4 B3 A3 G3 D4:2 B3:1 C4:1 D4 D3'),
  make('canon', 'Canon in D (simplified)', 'Johann Pachelbel', 'Medium', 72, 4,
    'F#5:2 E5 D5 C#5 B4 A4 B4 C#5 D5 C#5 B4 A4 G4 F#4 G4 E4 D5:4',
    'D3:2 A2 B2 F#2 G2 D2 G2 A2 D3 A2 B2 F#2 G2 D2 G2 A2 D3:4'),
  make('elise', 'Für Elise (opening)', 'Ludwig van Beethoven', 'Hard', 70, 1.5,
    'E5:0.5 D#5 E5 D#5 E5 B4 D5 C5 A4:1 r:0.5 C4:0.5 E4 A4 B4:1 r:0.5 E4:0.5 G#4 B4 C5:1 r:0.5 E4:0.5 ' +
    'E5 D#5 E5 D#5 E5 B4 D5 C5 A4:1 r:0.5 C4:0.5 E4 A4 B4:1 r:0.5 E4:0.5 C5 B4 A4:1.5',
    'r:4 A2:0.5 E3 A3 r:1.5 E2:0.5 E3 G#3 r:1.5 A2:0.5 E3 A3 r:4.5 A2:0.5 E3 A3 r:1.5 E2:0.5 E3 G#3 r:1.5 A2:0.5 E3 A3'),
];
