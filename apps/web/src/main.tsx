import { render } from "preact";
import { App } from "./app";
import "./shared/base.css";
import "./hub/hub.css";

render(<App />, document.getElementById("app")!);
