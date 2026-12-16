import { PanelRightClose, PanelRightOpen } from "lucide-react";

export default function RecordDetailsToggle({ open, onToggle, controls, className = "atlas-btn atlas-btn--default" }) {
  const Icon = open ? PanelRightClose : PanelRightOpen;
  return (
    <button type="button" className={className} aria-controls={controls} aria-expanded={open} onClick={onToggle}>
      <Icon width={15} height={15} aria-hidden="true" />
      {open ? "Hide details" : "Show details"}
    </button>
  );
}
