import { useRef, useState } from 'react';
import { uploadFigure } from '../../api/figures';
import { Icon } from '../ui';
import { QuestionFigure } from './QuestionFigure';

// Add, replace or remove a question's figure. A picture can be chosen, dropped,
// or pasted (e.g. a diagram snipped from a PDF with Win+Shift+S).
export function FigurePicker({ value, onChange, disabled = false }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const take = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      onChange(await uploadFigure(file));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const fromItems = (items) => [...(items || [])].find((it) => it.kind === 'file' && it.type.startsWith('image/'))?.getAsFile();

  return (
    <div
      className={`fig-picker ${value ? 'has-figure' : ''}`}
      onPaste={(e) => { const f = fromItems(e.clipboardData?.items); if (f) { e.preventDefault(); take(f); } }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files?.[0]); }}
    >
      {value && <QuestionFigure id={value} className="is-small" />}
      <div className="fig-picker-actions">
        <button type="button" className="fig-btn" onClick={() => input.current?.click()} disabled={disabled || busy}>
          <Icon name="plus" size={14} /> {busy ? 'Uploading…' : value ? 'Replace figure' : 'Add figure'}
        </button>
        {value && !busy && (
          <button type="button" className="fig-btn is-quiet" onClick={() => onChange('')} disabled={disabled}>
            <Icon name="trash" size={14} /> Remove
          </button>
        )}
        <span className="fig-hint">Circuit, graph or diagram. Choose, drop or paste a picture.</span>
      </div>
      {error && <p className="fig-error" role="alert">{error}</p>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => take(e.target.files?.[0])} />
    </div>
  );
}
