/** A question before something that cannot be taken back lightly: over a dimmed screen, the safe answer beside it. */
export function Confirm({ title, text, action, confirm, cancel }: {
  title: string;
  text?: string;
  action: string;
  confirm: () => void;
  cancel: () => void;
}) {
  return (
    <div class="backdrop" onClick={(e) => e.target === e.currentTarget && cancel()}>
      <div class="dialog" role="alertdialog" aria-label={title}>
        <p class="dialog-title">{title}</p>
        {text && <p class="dialog-text">{text}</p>}
        <div class="dialog-keys">
          <button type="button" class="danger" onClick={confirm}>{action}</button>
          <button type="button" onClick={cancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
