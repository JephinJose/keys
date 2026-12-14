import type { Notice } from './MainScreen';

export function NoticeBar({ notice, setNotice }: { notice: Notice | null; setNotice: (notice: Notice | null) => void }) {
  return notice && (
    <div class="notice calm" role="alert">
      <span>{notice.text}</span>
      <button type="button" onClick={() => { notice.undo(); setNotice(null); }}>Undo</button>
    </div>
  );
}
