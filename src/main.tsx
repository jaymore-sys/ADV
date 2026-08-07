import React from "react";
import ReactDOM from "react-dom/client";
import { AromaWebApp } from "@/components/aroma-web-app";
import "./globals.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AromaWebApp />
  </React.StrictMode>,
);
