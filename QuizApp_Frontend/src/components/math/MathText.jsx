import { useMemo } from 'react';
import katex from 'katex';
import 'katex/contrib/mhchem'; // chemistry: \ce{H2O}, \pu{9.8 m/s^2}
import 'katex/dist/katex.min.css';
import { splitMath } from '../../utils/mathText';
import '../../styles/Math.css';

// Text that may contain LaTeX maths (see utils/mathText.js), drawn with KaTeX.
// A typo in the maths shows the source in red instead of breaking the page.
function renderMath(src, display) {
  return katex.renderToString(src, {
    displayMode: display,
    throwOnError: false,
    strict: 'ignore',
    trust: false,      // no links or HTML from question text
    maxSize: 20,
    maxExpand: 500,
  });
}

export function MathText(props) {
  const { text, as: Tag = 'span', className = '', ...rest } = props;
  const parts = useMemo(() => {
    const split = splitMath(text);
    // Text that is only maths (an option like $\frac{2}{3}$) is drawn full size,
    // not squeezed to fit a line of prose
    if (split.length === 1 && split[0].math !== undefined && !split[0].display) {
      return [{ math: `\\displaystyle ${split[0].math}`, display: false }];
    }
    return split;
  }, [text]);
  return (
    <Tag className={`math-text ${className}`.trim()} {...rest}>
      {parts.map((p, i) => (p.math === undefined
        ? <span key={i}>{p.text}</span>
        // KaTeX output is built from the LaTeX alone (trust: false), so it's safe HTML
        : <span key={i} className={p.display ? 'math-display' : 'math-inline'} dangerouslySetInnerHTML={{ __html: renderMath(p.math, p.display) }} />))}
    </Tag>
  );
}
