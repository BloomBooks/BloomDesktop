import {
    ConfigrBoolean,
    ConfigrGroup,
    ConfigrInput,
    ConfigrPage,
} from "@sillsdev/config-r";
import { useL10n } from "../../react_components/l10nHooks";
import { useOnlineServicesGroup } from "./OnlineServicesGroup";
import { ISettingsPage, ISettingsPageContext } from "./settingsPage";

/**
 * The Advanced page of the Collection Settings dialog: whether Bloom updates itself, the
 * collection's name, and the services that Bloom uses with the person's own keys.
 */
export function useAdvancedPage(context: ISettingsPageContext): ISettingsPage {
    const label = useL10n("Advanced", "Common.Advanced");
    const programLabel = useL10n(
        "Program",
        "CollectionSettingsDialog.AdvancedTab.Program",
    );
    const autoUpdateLabel = useL10n(
        "Automatically Update Bloom",
        "CollectionSettingsDialog.AdvancedTab.AutoUpdate",
    );
    const autoUpdateDescription = useL10n(
        "When a new version of Bloom is available, Bloom will get it for you.",
        "CollectionSettingsDialog.AdvancedTab.AutoUpdate.Description",
    );
    const collectionLabel = useL10n(
        "Collection",
        "CollectionSettingsDialog.AdvancedTab.Collection",
    );
    const collectionNameLabel = useL10n(
        "Collection Name",
        "NewCollectionWizard.CollectionName",
    );
    const noRenameTeamCollectionMessage = useL10n(
        "The collection name cannot be changed because this is a Team Collection. Contact the Bloom team for more information.",
        "CollectionSettingsDialog.AdvancedTab.NoRenameTeamCollection",
    );

    const onlineServicesGroup = useOnlineServicesGroup(context);

    const isTeamCollection = context.settings.isTeamCollection;

    const element = (
        <ConfigrPage label={label} pageKey="advanced" topLevel={true}>
            {/* Automatic updating is a setting of Bloom on this computer, not of the collection. */}
            <ConfigrGroup label={programLabel}>
                <ConfigrBoolean
                    label={autoUpdateLabel}
                    description={autoUpdateDescription}
                    path="advanced.autoUpdate"
                />
            </ConfigrGroup>
            <ConfigrGroup label={collectionLabel}>
                {/* A Team Collection may not be renamed. */}
                <ConfigrInput
                    label={collectionNameLabel}
                    path="advanced.collectionName"
                    disabled={isTeamCollection}
                    description={
                        isTeamCollection
                            ? noRenameTeamCollectionMessage
                            : undefined
                    }
                />
            </ConfigrGroup>
            {onlineServicesGroup}
        </ConfigrPage>
    );
    return { element };
}
