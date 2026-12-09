import { figureUrl } from '../../api/figures';
import '../../styles/Math.css';

// The picture attached to a question (circuit, graph, diagram). Opens full size.
export function QuestionFigure({ id, className = '' }) {
  if (!id) return null;
  const src = figureUrl(id);
  return (
    <figure className={`q-figure ${className}`.trim()}>
      <a href={src} target="_blank" rel="noopener noreferrer" title="Open the figure full size">
        <img src={src} alt="Figure for this question" loading="lazy" decoding="async" />
      </a>
    </figure>
  );
}
