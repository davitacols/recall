import { Link } from "react-router-dom";
import "../styles/recordPages.css";

export default function FirstDecisionPaths() {
  return (
    <div className="first-decision-paths">
      <p>Record a decision with its rationale, or connect GitHub to review discussions captured from merged pull requests.</p>
      <div className="record-actions">
        <Link className="atlas-btn atlas-btn--primary" to="/decisions/new?first=1">Record your first decision</Link>
        <Link className="atlas-btn atlas-btn--default" to="/integrations/github">Connect GitHub</Link>
      </div>
    </div>
  );
}
