import React from "react";
import { Breadcrumb } from "./atlas";
import "../styles/recordPages.css";

export default function RecordPageHeader({ breadcrumb, title, subtitle, meta, actions, tabs }) {
  return (
    <header className="memory-header">
      {breadcrumb && <Breadcrumb items={breadcrumb} />}
      <div className="memory-header-row">
        <div className="memory-header-main">
          {meta && <div className="memory-header-meta">{meta}</div>}
          <h1 className="memory-title">{title}</h1>
          {subtitle && <div className="memory-subtitle">{subtitle}</div>}
        </div>
        {actions && <div className="memory-actions">{actions}</div>}
      </div>
      {tabs && <div className="memory-tabs">{tabs}</div>}
    </header>
  );
}
