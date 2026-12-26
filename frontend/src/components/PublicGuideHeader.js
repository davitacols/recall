import React from "react";
import { Link, NavLink } from "react-router-dom";
import { ArrowUpRightIcon } from "@heroicons/react/24/outline";
import BrandLogo from "./BrandLogo";
import "../styles/publicGuide.css";

export default function PublicGuideHeader({ appHref = "/login", signedIn = false }) {
  return (
    <header className="guide-header">
      <div className="guide-width guide-header-inner">
        <Link to="/" className="guide-brand" aria-label="Knoledgr home"><BrandLogo tone="neutral" /></Link>
        <nav aria-label="Public navigation" className="guide-navigation">
          <NavLink to="/docs">Docs</NavLink>
          <NavLink to="/partners">Partners</NavLink>
        </nav>
        <Link className="guide-button guide-button-primary" to={appHref}>
          {signedIn ? "Open workspace" : "Sign in"} <ArrowUpRightIcon width={14} aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
