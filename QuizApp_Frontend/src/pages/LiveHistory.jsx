import { Navigate } from 'react-router-dom';

// Past games are now the "Past games" tab of the Live page; old links land there
export default function LiveHistory() {
  return <Navigate to="/live?tab=past" replace />;
}
