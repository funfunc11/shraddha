import { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GALLERY_SHORTCUTS = [
  { keys: ['/'], label: 'Focus search bar' },
  { keys: ['Ctrl', 'K'], label: 'Focus search bar' },
  { keys: ['?'], label: 'Toggle keyboard shortcuts' },
  { keys: ['Esc'], label: 'Close dialog or clear search' },
];

const VIEWER_SHORTCUTS = [
  { keys: ['←', '→'], label: 'Previous / next item' },
  { keys: ['+', '−'], label: 'Zoom in / zoom out' },
  { keys: ['0'], label: 'Fit to screen' },
  { keys: ['1'], label: 'Actual 1:1 native size' },
  { keys: ['F'], label: 'Toggle fullscreen / maximize' },
  { keys: ['[' , ']'], label: 'Rotate 90° left / right' },
  { keys: ['H'], label: 'Flip horizontal' },
  { keys: ['I'], label: 'Toggle inspector panel' },
  { keys: ['T'], label: 'Toggle thumbnail filmstrip' },
  { keys: ['S'], label: 'Toggle slideshow' },
  { keys: ['R'], label: 'Restart video / replay GIF' },
];

const VIDEO_SHORTCUTS = [
  { keys: ['Space', 'K'], label: 'Play / pause video' },
  { keys: ['M'], label: 'Mute / unmute audio' },
  { keys: ['Shift', '←/→'], label: 'Seek backward / forward 5s' },
  { keys: [',', '.'], label: 'Step frame backward / forward' },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="shortcuts-dialog"
      aria-labelledby="shortcuts-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="shortcuts-panel">
        <div className="shortcuts-header">
          <div className="shortcuts-title-wrap">
            <Keyboard size={18} aria-hidden="true" />
            <h2 id="shortcuts-title">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            className="icon-btn shortcuts-close"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
          >
            <X size={17} />
          </button>
        </div>

        <div className="shortcuts-body">
          <section className="shortcuts-section">
            <h3>Gallery</h3>
            <ul className="shortcuts-list">
              {GALLERY_SHORTCUTS.map((item) => (
                <li key={item.keys.join('+')}>
                  <span>{item.label}</span>
                  <span className="kbd-group">
                    {item.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="shortcuts-section">
            <h3>Viewer (Images &amp; Videos)</h3>
            <ul className="shortcuts-list">
              {VIEWER_SHORTCUTS.map((item) => (
                <li key={item.keys.join('+')}>
                  <span>{item.label}</span>
                  <span className="kbd-group">
                    {item.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="shortcuts-section">
            <h3>Video Playback</h3>
            <ul className="shortcuts-list">
              {VIDEO_SHORTCUTS.map((item) => (
                <li key={item.keys.join('+')}>
                  <span>{item.label}</span>
                  <span className="kbd-group">
                    {item.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </dialog>
  );
}
