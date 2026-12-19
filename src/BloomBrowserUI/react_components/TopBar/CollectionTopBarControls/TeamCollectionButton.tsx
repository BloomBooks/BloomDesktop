import { css } from "@emotion/react";
import * as React from "react";
import { TopBarButton } from "../../TopBarButton";
import { getBloomApiPrefix, post } from "../../../utils/bloomApi";
import { kBloomYellow } from "../../../bloomMaterialUITheme";
import { kBloomGray } from "../../../utils/colorUtils";
import { TeamCollectionStatus } from "../../../teamCollection/TeamCollectionStatus";

const bloomApiPrefix = getBloomApiPrefix(false);

const kTeamCollectionIcon = `${bloomApiPrefix}images/Team32x32.png`;
const kNewStuffIcon = `${bloomApiPrefix}images/TC Button Updates Available.png`;
const kDisconnectedIcon = `${bloomApiPrefix}images/Disconnected.svg`;
const kWarningIcon = `${bloomApiPrefix}images/TC Button Warning.png`;
const kSmallTcIcon = `${bloomApiPrefix}images/TC Button Grey Small Team.png`;

const statusColors: Partial<Record<TeamCollectionStatus, string>> = {
    Nominal: "white",
    NewStuff: "rgb(88, 210, 85)",
    Disconnected: kBloomYellow,
    Error: kBloomYellow,
    ClobberPending: kBloomYellow,
};

const nominalLabel = {
    l10nKey: "TeamCollection.TeamCollection",
    english: "Team Collection",
};
const problemsLabel = {
    l10nKey: "TeamCollection.ProblemsEncountered",
    english: "Problems Encountered",
};
const statusLabels: Partial<
    Record<TeamCollectionStatus, { l10nKey: string; english: string }>
> = {
    Nominal: nominalLabel,
    NewStuff: {
        l10nKey: "TeamCollection.UpdatesAvailable",
        english: "Updates Available",
    },
    Disconnected: {
        l10nKey: "TeamCollection.Disconnected",
        english: "Disconnected",
    },
    Error: problemsLabel,
    ClobberPending: problemsLabel,
};

const statusIcons: Partial<Record<TeamCollectionStatus, string>> = {
    Nominal: kTeamCollectionIcon,
    NewStuff: kNewStuffIcon,
    Disconnected: kDisconnectedIcon,
    Error: kWarningIcon,
    ClobberPending: kWarningIcon,
};

export const TeamCollectionButton: React.FunctionComponent<{
    status: TeamCollectionStatus;
}> = (props) => {
    const handleTeamCollectionClick = React.useCallback(() => {
        post("teamCollection/showStatusDialog");
    }, []);

    if (props.status === "None") {
        return <div />;
    }

    const statusColor = statusColors[props.status] || "white";
    const statusLabel = statusLabels[props.status] || nominalLabel;
    const iconPath = statusIcons[props.status] || kTeamCollectionIcon;
    return (
        <div
            css={css`
                position: relative;
            `}
        >
            {props.status !== "Nominal" && (
                <img
                    src={kSmallTcIcon}
                    css={css`
                        position: absolute;
                        top: 8px;
                        left: 8px;
                        width: 16px;
                    `}
                />
            )}
            <TopBarButton
                testId="team-collection-button"
                iconPath={iconPath}
                labelL10nKey={statusLabel.l10nKey}
                labelEnglish={statusLabel.english}
                onClick={handleTeamCollectionClick}
                backgroundColor={kBloomGray}
                textColor={statusColor}
                cssOverrides={css`
                    border-radius: 8px;
                    grid-template-rows: 40px auto;
                    padding: 4px 16px 6px 16px;
                `}
            />
        </div>
    );
};
