// What recoverFromRefusedDevServerConnect.uitest.ts renders: the least that shows the harness
// loaded its modules and rendered a component.
import * as React from "react";

export const RecoveryTestComponent: React.FunctionComponent<{
    text: string;
}> = (props) => <div data-testid="recovery-test-component">{props.text}</div>;
