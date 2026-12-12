// What gotoDevServer.uitest.ts renders: the least that shows the harness loaded its modules and
// rendered a component.
import * as React from "react";

export const GotoDevServerTestComponent: React.FunctionComponent<{
    text: string;
}> = (props) => (
    <div data-testid="goto-dev-server-test-component">{props.text}</div>
);
