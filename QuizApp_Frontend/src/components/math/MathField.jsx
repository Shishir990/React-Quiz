import { useRef } from 'react';
import { hasMath } from '../../utils/mathText';
import { MathText } from './MathText';

// Common pieces of maths, physics and engineering notation, inserted at the cursor.
// String.raw keeps the LaTeX backslashes as typed.
const SNIPPETS = [
  { label: 'a/b', title: 'Fraction', tex: String.raw`$\frac{a}{b}$` },
  { label: 'x²', title: 'Power', tex: String.raw`$x^{2}$` },
  { label: 'x₁', title: 'Subscript', tex: String.raw`$x_{1}$` },
  { label: '√', title: 'Square root', tex: String.raw`$\sqrt{x}$` },
  { label: 'Σ', title: 'Summation', tex: String.raw`$\sum_{r=1}^{n}$` },
  { label: '∫', title: 'Integral', tex: String.raw`$\int_{a}^{b} f(x)\,dx$` },
  { label: 'lim', title: 'Limit', tex: String.raw`$\lim_{n \to \infty}$` },
  { label: 'd/dx', title: 'Derivative', tex: String.raw`$\frac{dy}{dx}$` },
  { label: '→F', title: 'Vector', tex: String.raw`$\vec{F}$` },
  { label: '[ ]', title: 'Matrix', tex: String.raw`$\begin{bmatrix} a & b \\ c & d \end{bmatrix}$` },
  { label: 'θ', title: 'Theta', tex: String.raw`$\theta$` },
  { label: 'π', title: 'Pi', tex: String.raw`$\pi$` },
  { label: 'Ω', title: 'Ohm', tex: String.raw`$\Omega$` },
  { label: 'μ', title: 'Mu (micro)', tex: String.raw`$\mu$` },
  { label: '°', title: 'Degree', tex: String.raw`$^\circ$` },
  { label: '≤', title: 'Less than or equal', tex: String.raw`$\le$` },
  { label: '±', title: 'Plus or minus', tex: String.raw`$\pm$` },
  { label: 'H₂O', title: 'Chemical formula', tex: String.raw`$\ce{H2O}$` },
];

// A text field that understands LaTeX between $ signs. Shows the result below as you
// type, and (with `toolbar`) buttons that insert common notation.
export function MathField(props) {
  const { as: Tag = 'input', value, onChange, toolbar = false, previewClassName = '', ...rest } = props;
  const ref = useRef(null);

  const insert = (tex) => {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const before = value.slice(0, start);
    const spacer = before && !/\s$/.test(before) ? ' ' : '';
    const next = `${before}${spacer}${tex}${value.slice(end)}`;
    onChange(next);
    const caret = before.length + spacer.length + tex.length;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
  };

  return (
    <div className="math-field">
      {toolbar && (
        <div className="math-toolbar" role="toolbar" aria-label="Insert maths">
          {SNIPPETS.map((s) => (
            <button key={s.title} type="button" className="math-tool" title={`${s.title}: ${s.tex}`} onClick={() => insert(s.tex)}>
              {s.label}
            </button>
          ))}
          <span className="math-toolbar-hint">Maths goes between $ signs</span>
        </div>
      )}
      <Tag ref={ref} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {hasMath(value) && (
        <div className={`math-preview ${previewClassName}`.trim()} aria-label="Preview">
          <MathText text={value} />
        </div>
      )}
    </div>
  );
}
