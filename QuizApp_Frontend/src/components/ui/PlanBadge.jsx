import { Icon } from './Icon';

// Marks a paying player: plan is 'Pro' or 'Premium' (nothing for free players)
export function PlanBadge({ plan }) {
  if (!plan) return null;
  return (
    <span className={`db-plan is-${plan.toLowerCase()}`} title={`${plan} member`}>
      <Icon name="star" size={10} />{plan}
    </span>
  );
}
