import type { ComponentChildren } from 'preact';

const Icon = ({ children, class: name = '' }: { children: ComponentChildren; class?: string }) => (
  <svg class={`icon ${name}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">{children}</svg>
);

/** Marks what only works with a cable. */
export const UsbIcon = () => (
  <Icon class="usb">
    <path d="M12 20V5M9.5 7.5 12 4l2.5 3.5M12 16l-5-3v-2.5M12 13.5l5-3V8" />
    <circle cx="12" cy="20.5" r="1.8" fill="currentColor" /><circle cx="7" cy="9.5" r="1.3" fill="currentColor" />
    <path d="M15.8 5.6h2.4V8h-2.4z" fill="currentColor" />
  </Icon>
);
export const HomeIcon = () => <Icon><path d="M4 11.5 12 4l8 7.5M6.5 9.5V20h11V9.5M10 20v-6h4v6" /></Icon>;
export const NewIcon = () => <Icon><path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" /></Icon>;
export const ListIcon = () => <Icon><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></Icon>;
export const RecordIcon = () => <Icon><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" fill="currentColor" /></Icon>;
/** Four tiles. */
export const UtilitiesIcon = () => <Icon><path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z" /></Icon>;
/** A list with a play sign: the songs on the stick. */
export const SongsIcon = () => <Icon><path d="M4 6h16M4 12h7M4 18h7M15 11.5v7l5.5-3.5z" /></Icon>;
export const SettingsIcon = () => <Icon><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" /></Icon>;
/** A sustain pedal from above, standing up: the base plate, the hinge block at the top, and the foot paddle. */
export const PedalIcon = () => (
  <svg class="icon pedal" viewBox="0 0 16 26" fill="currentColor" aria-hidden="true">
    <rect x="1" y="1" width="14" height="24" rx="3" fill="none" stroke="currentColor" stroke-width="1.5" />
    <rect x="3.5" y="3.3" width="9" height="4.7" rx="1" />
    <path d="M4.3 9.6h7.4l.6 10.6a2 2 0 0 1-2 2.1H5.7a2 2 0 0 1-2-2.1z" />
  </svg>
);
export const EditIcon = () => <Icon><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></Icon>;
export const MetronomeIcon = () => <Icon><path d="M8.5 4h7L19 20H5L8.5 4zM6.5 15h11M12 15l5-8" /></Icon>;
/** A speaker; with sound waves when it plays, crossed out when it is quiet. */
export const SpeakerIcon = ({ on }: { on: boolean }) => (
  <Icon><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />{on ? <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}</Icon>
);
const Solid = ({ d }: { d: string }) => <svg class="solid" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={d} /></svg>;
export const PreviousIcon = () => <Solid d="M5 5h2.5v14H5zM19 5v14L8.5 12z" />;
export const RewindIcon = () => <Solid d="M12 5.5v13L2.5 12zM21.5 5.5v13L12 12z" />;
export const ForwardIcon = () => <Solid d="M12 5.5v13l9.5-6.5zM2.5 5.5v13L12 12z" />;
export const NextIcon = () => <Solid d="M16.5 5H19v14h-2.5zM5 5v14l10.5-7z" />;
export const PlayIcon = () => <Icon><path d="M8 5v14l11-7z" /></Icon>;
export const StopIcon = () => <Icon><path d="M7 7h10v10H7z" /></Icon>;
/** A cloud with two turning arrows: sync. */
export const CloudSyncIcon = () => (
  <Icon><path d="M7 19h10.5a4.5 4.5 0 0 0 .5-8.97A6 6 0 0 0 6.34 9.1 5 5 0 0 0 7 19z" stroke-width="1.6" />
    <path d="M9.6 13.2a2.6 2.6 0 0 1 4.5-1.4M14.4 15a2.6 2.6 0 0 1-4.5 1.4" stroke-width="1.4" />
    <path d="M14.4 10.6v1.5h-1.5M9.6 17.6v-1.5h1.5" stroke-width="1.4" /></Icon>
);
