import * as React from "react";
import { ConfigrBoolean, ConfigrGroup, ConfigrPage } from "@sillsdev/config-r";
import { useGetFeatureStatus } from "../../react_components/featureStatus";
import { useL10n } from "../../react_components/l10nHooks";
import { RowWithSubscriptionBadge } from "../../react_components/RowWithSubscriptionBadge";
import { ISettingsPage, ISettingsPageContext } from "./settingsPage";

// ExperimentalFeatures.kTeamCollections in C#: the key of the feature in values.experimental.
export const kTeamCollectionsFeatureToken = "team-collections";
// ExperimentalFeatures.kTables in C#.
const kTablesFeatureToken = "tables";
// ExperimentalFeatures.kAssistant in C#.
const kAssistantFeatureToken = "assistant";

// One row of the Experimental page: a checkbox that turns an experimental feature on or off, with
// the badge for the subscription feature it needs.
const ExperimentalFeatureSetting: React.FunctionComponent<{
    label: string;
    description?: string;
    // The feature's token in ExperimentalFeatures.cs, which is its key in values.experimental.
    featureToken: string;
    // The feature name features/status knows it by. We assume every experimental feature needs a
    // subscription tier; supporting one that doesn't isn't worth the extra code until there is one.
    subscriptionFeature: string;
    disabled: boolean;
}> = (props) => (
    <RowWithSubscriptionBadge
        subscriptionFeature={props.subscriptionFeature}
        alignWithCheckbox={true}
    >
        <ConfigrBoolean
            label={props.label}
            description={props.description}
            path={`experimental.${props.featureToken}`}
            disabled={props.disabled}
        />
    </RowWithSubscriptionBadge>
);

/**
 * The Experimental page of the Collection Settings dialog: the experimental features a user can
 * turn on.
 */
export function useExperimentalPage(
    context: ISettingsPageContext,
): ISettingsPage {
    const label = useL10n(
        "Experimental",
        "CollectionSettingsDialog.ExperimentalPage",
    );
    const teamCollectionsLabel = useL10n(
        "Team Collections",
        "TeamCollection.TeamCollections",
    );
    const tablesLabel = useL10n(
        "Tables",
        "CollectionSettingsDialog.AdvancedTab.Experimental.Tables",
    );
    const assistantLabel = useL10n(
        "AI Assistant",
        "CollectionSettingsDialog.AdvancedTab.Experimental.Assistant",
    );
    const assistantDescription = useL10n(
        "Chat with an AI that can work on your books. For example, ask it to add a quiz or a game, make a landscape version for phones, change something in every book of the collection, or answer a question about your books. You can undo what it does. It works with your own Claude, ChatGPT or Gemini account, or you can purchase credits on OpenRouter.",
        "CollectionSettingsDialog.AdvancedTab.Experimental.Assistant.Description",
    );

    // Asked when the dialog opens, not when Config-R mounts this page (it mounts only the page
    // showing), so the answer is in before anyone gets here. Until then the box stays disabled.
    const teamCollectionStatus = useGetFeatureStatus("TeamCollection");
    const tablesStatus = useGetFeatureStatus("Table");
    const assistantStatus = useGetFeatureStatus("AiAssistant");

    const element = (
        <ConfigrPage label={label} pageKey="experimental" topLevel={true}>
            {/* No label: the page title already says "Experimental". */}
            <ConfigrGroup>
                <ExperimentalFeatureSetting
                    label={teamCollectionsLabel}
                    featureToken={kTeamCollectionsFeatureToken}
                    subscriptionFeature="TeamCollection"
                    disabled={
                        teamCollectionStatus?.enabled !== true ||
                        // Someone in a Team Collection may not turn the feature off.
                        (context.settings.isTeamCollection &&
                            context.settings.values.experimental[
                                kTeamCollectionsFeatureToken
                            ])
                    }
                />
                <ExperimentalFeatureSetting
                    label={tablesLabel}
                    featureToken={kTablesFeatureToken}
                    subscriptionFeature="Table"
                    disabled={tablesStatus?.enabled !== true}
                />
                <ExperimentalFeatureSetting
                    label={assistantLabel}
                    description={assistantDescription}
                    featureToken={kAssistantFeatureToken}
                    subscriptionFeature="AiAssistant"
                    disabled={assistantStatus?.enabled !== true}
                />
            </ConfigrGroup>
        </ConfigrPage>
    );
    return { element };
}
