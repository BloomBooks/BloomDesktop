import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderRoot, unmountRoot } from "../utils/reactRender";
import { administratorsAreValid } from "../teamCollection/administrators";
import {
    ICollectionSettingsReply,
    ICollectionSettingsResponse,
    ICollectionSettingsValues,
} from "./collectionSettingsTypes";

const initialValues: ICollectionSettingsValues = {
    languages: {
        language1: {
            tag: "xkal",
            name: "Kalaba",
            isCustomName: false,
            fontName: "Andika",
            isRightToLeft: false,
            lineHeight: 0,
            breaksLinesOnlyAtSpaces: false,
            baseUIFontSizeInPoints: 10,
        },
        language2: {
            tag: "en",
            name: "English",
            isCustomName: false,
            fontName: "Andika",
            isRightToLeft: false,
            lineHeight: 0,
            breaksLinesOnlyAtSpaces: false,
            baseUIFontSizeInPoints: 10,
        },
        language3: null,
        signLanguage: null,
        pageNumberStyle: "Decimal",
    },
    frontBackMatter: {
        xmatter: "Traditional",
        showQrCode: false,
        qrcodeCaption: "",
        country: "",
        province: "",
        district: "",
    },
    subscription: { code: "Saved-Code-123456-7890" },
    teamCollection: { administrators: "", createInFolder: "" },
    bloomLibrary: { defaultBookshelf: "" },
    advanced: { autoUpdate: true, collectionName: "Test Collection" },
    experimental: {
        "team-collections": false,
        tables: false,
        assistant: false,
    },
    // Untidy, as a hand-edited reader tools file might have it.
    readerTools: { letters: "a  b,c", sentencePunct: "", isUnreadable: false },
};

// The folder the Create Team Collection dialog starts with, as the GET reports it.
const kDropboxFolder = "C:\\Users\\me\\Dropbox";

const settingsResponse: ICollectionSettingsResponse = {
    values: initialValues,
    restartPaths: ["frontBackMatter.xmatter", "languages.language3.tag"],
    isTeamCollection: false,
    xmatterPacks: [
        {
            value: "Traditional",
            label: "Traditional",
            description: "Title page and credits page inside the covers.",
        },
        {
            value: "Device",
            label: "Device",
            description: "Made for reading on phones.",
        },
    ],
    xmatterChosenByBranding: false,
    editingABlorgBook: false,
    defaultTeamCollectionFolder: kDropboxFolder,
    defaultFontName: "Andika",
    pageNumberStyleChoices: [
        { value: "Decimal", label: "Decimal" },
        { value: "Devanagari", label: "Devanagari" },
    ],
};

const {
    mockGet,
    mockPostJson,
    mockUseApiObject,
    mockCloseDialog,
    dialogState,
    teamCollectionFeature,
    tableFeature,
    assistantFeature,
    enterpriseBookshelves,
} = vi.hoisted(() => ({
    mockGet: vi.fn(),
    mockPostJson: vi.fn(),
    // Only the badge preview uses it, to get the badge's HTML from C#.
    mockUseApiObject: vi.fn(),
    mockCloseDialog: vi.fn(),
    // Lets a test close and re-open the dialog, which is what the real launch plumbing does, and
    // launch it again (a new event) while it is open.
    dialogState: { open: true, openingEvent: {} as Record<string, unknown> },
    // Whether Bloom has answered the subscription check yet, and whether the collection's tier
    // includes Team Collections.
    teamCollectionFeature: { loaded: true, enabled: true },
    // The same, for Tables.
    tableFeature: { loaded: true, enabled: true },
    // The same, for the Assistant.
    assistantFeature: { loaded: true, enabled: true },
    // What useGetEnterpriseBookshelves reports: the subscription's shelves (after its "none"),
    // and whether Bloom Library could not be reached.
    enterpriseBookshelves: {
        shelves: [] as { value: string; label: string; tooltip: string }[],
        error: false,
    },
}));

vi.mock("./useGetEnterpriseBookshelves", () => ({
    useGetEnterpriseBookshelves: () => ({
        project: "",
        defaultBookshelfUrlKey: "",
        validBookshelves: [
            { value: "none", label: "None", tooltip: "" },
            ...enterpriseBookshelves.shelves,
        ],
        error: enterpriseBookshelves.error,
    }),
}));

vi.mock("../react_components/featureStatus", () => ({
    useGetFeatureStatus: (featureName: string | undefined) => {
        let feature = teamCollectionFeature;
        if (featureName === "Table") feature = tableFeature;
        else if (featureName === "AiAssistant") feature = assistantFeature;
        return feature.loaded ? { enabled: feature.enabled } : undefined;
    },
}));

vi.mock("../react_components/requiresSubscription", () => ({
    BloomSubscriptionIndicatorIconAndText: (props: { feature: string }) => (
        <div data-testid="subscription-badge" data-feature={props.feature} />
    ),
}));

// The Subscription page's code editor and status talk to Bloom themselves. These
// stand-ins show the code they were given, and let a test type a new one.
vi.mock("./subscriptionCodeControl", () => ({
    SubscriptionControls: (props: {
        code: string;
        onCodeChange: (code: string) => void;
    }) => (
        <div>
            <div data-testid="subscription-code">{props.code}</div>
            <button
                data-testid="type-subscription-code"
                onClick={() => props.onCodeChange(" New-Code-654321-0987 ")}
            />
            <button
                data-testid="clear-subscription-code"
                onClick={() => props.onCodeChange("")}
            />
        </div>
    ),
}));

vi.mock("../collectionsTab/SubscriptionStatus", () => ({
    SubscriptionStatus: () => null,
}));

vi.mock("../react_components/markdown", () => ({
    Markdown: () => null,
}));

// On the Subscription page, the note box holds only the community invitation.
vi.mock("../react_components/boxes", () => ({
    NoteBox: () => <div data-testid="community-invitation" />,
    ErrorBox: (props: { children?: React.ReactNode }) => (
        <div data-testid="error-box">{props.children}</div>
    ),
}));

// The Team Collection page's pieces talk to Bloom themselves. These stand-ins show what they were
// given, and let a test type administrators or choose a folder.
vi.mock("../teamCollection/TeamCollectionSettings", () => ({
    TeamCollectionSettings: (props: {
        administrators: string;
        onAdministratorsChange: (administrators: string) => void;
        onCreateTeamCollection: () => void;
        renameUnsaved?: boolean;
    }) => (
        <div>
            <div data-testid="administrators">{props.administrators}</div>
            <div data-testid="rename-unsaved">
                {String(!!props.renameUnsaved)}
            </div>
            <button
                data-testid="type-valid-administrators"
                onClick={() =>
                    props.onAdministratorsChange(
                        " a@example.com, b@example.com ",
                    )
                }
            />
            <button
                data-testid="type-invalid-administrators"
                onClick={() => props.onAdministratorsChange("a@example.com, b")}
            />
            <button
                data-testid="create-team-collection"
                onClick={props.onCreateTeamCollection}
            />
        </div>
    ),
}));

vi.mock("../teamCollection/CreateTeamCollection", () => ({
    CreateTeamCollectionDialog: (props: {
        defaultRepoFolder: string;
        onFolderChosen: (folder: string) => void;
        onClose: () => void;
    }) => (
        <div data-testid="create-dialog">
            <div data-testid="create-dialog-folder">
                {props.defaultRepoFolder}
            </div>
            <button
                data-testid="create-dialog-ok"
                onClick={() => props.onFolderChosen(props.defaultRepoFolder)}
            />
            <button
                data-testid="create-dialog-cancel"
                onClick={props.onClose}
            />
        </div>
    ),
}));

vi.mock("../utils/bloomApi", () => ({
    get: mockGet,
    postJson: mockPostJson,
    useApiObject: mockUseApiObject,
    // Like the real one, asks once per URL through get, so the GETs the tests answer and check
    // all go through mockGet.
    useApiData: <T,>(urlSuffix: string, defaultValue: T): T => {
        const [value, setValue] = React.useState<T>(defaultValue);
        React.useEffect(() => {
            mockGet(urlSuffix, (result: { data: T }) => setValue(result.data));
        }, [urlSuffix]);
        return value;
    },
}));

vi.mock("../react_components/l10nHooks", () => ({
    useL10n: (englishText: string) => englishText,
}));

vi.mock("../react_components/BloomDialog/BloomDialogPlumbing", () => ({
    useEventLaunchedBloomDialog: () => ({
        openingEvent: dialogState.openingEvent,
        closeDialog: mockCloseDialog,
        propsForBloomDialog: { open: dialogState.open },
    }),
}));

vi.mock("../react_components/BloomDialog/BloomDialog", () => ({
    // The real Cancel button and the dialog frame's close both route through BloomDialog's
    // onCancel, so this stand-in exposes that as a button the tests can click.
    BloomDialog: (props: React.PropsWithChildren<{ onCancel: () => void }>) => (
        <div>
            <button data-testid="dialog-cancel" onClick={props.onCancel} />
            {props.children}
        </div>
    ),
    DialogBottomButtons: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
    DialogBottomLeftButtons: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
    DialogMiddle: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
    DialogTitle: (props: { title: string }) => <div>{props.title}</div>,
}));

vi.mock("../react_components/BloomDialog/commonDialogComponents", () => ({
    DialogOkButton: (props: {
        onClick: () => void;
        enabled?: boolean;
        englishText?: string;
    }) => (
        <button
            data-testid="dialog-ok"
            disabled={props.enabled === false}
            onClick={props.onClick}
        >
            {props.englishText ?? "OK"}
        </button>
    ),
    DialogCancelButton: () => null,
    DialogCloseButton: (props: { onClick: () => void }) => (
        <button data-testid="dialog-close" onClick={props.onClick} />
    ),
    DialogHelpButton: (props: { helpId: string }) => (
        <button data-testid="dialog-help" data-help-id={props.helpId} />
    ),
}));

const {
    MockConfigrGroup,
    MockConfigrStatic,
    MockMountedWith,
    MockShownPage,
    withPaneRef,
} = vi.hoisted(() => ({
    // The dialog gives ConfigrPane a ref, so the stand-in must accept one; this passes it on
    // to the stand-in as its paneRef prop.
    withPaneRef: <P,>(Pane: React.FunctionComponent<P>) => {
        const PaneTakingRef = Pane as unknown as React.FunctionComponent<{
            paneRef: React.ForwardedRef<unknown>;
        }>;
        const MockConfigrPane = React.forwardRef((props: object, ref) => (
            <PaneTakingRef {...props} paneRef={ref} />
        ));
        MockConfigrPane.displayName = "MockConfigrPane";
        return MockConfigrPane;
    },
    // The page the pane shows. Like Config-r, it opens on the initially selected page, moves
    // when the user clicks another one, and moves when the pane's handle asks it to.
    MockShownPage: (props: {
        paneRef: React.ForwardedRef<unknown>;
        initialPageKey?: string;
    }) => {
        const [shownPageKey, setShownPageKey] = React.useState(
            props.initialPageKey,
        );
        React.useImperativeHandle(props.paneRef, () => ({
            selectTopLevelPage: setShownPageKey,
        }));
        return (
            <>
                <div data-testid="shown-page">{shownPageKey}</div>
                <button
                    data-testid="user-shows-bloom-library"
                    onClick={() => setShownPageKey("bloomLibrary")}
                />
            </>
        );
    },
    // What the pane was given as it mounted; later renders do not change it, as in Config-r.
    MockMountedWith: (props: { collectionName: string; pageKey?: string }) => {
        const [mountedWith] = React.useState(props);
        return (
            <>
                <div data-testid="initial-collection-name">
                    {mountedWith.collectionName}
                </div>
                <div data-testid="initial-page-key">{mountedWith.pageKey}</div>
            </>
        );
    },
    MockConfigrGroup: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
    MockConfigrStatic: (props: React.PropsWithChildren<object>) => (
        <div>{props.children}</div>
    ),
}));

vi.mock("@sillsdev/config-r", () => ({
    ConfigrPane: withPaneRef(
        (props: {
            children: React.ReactNode;
            initialValues: ICollectionSettingsValues;
            initiallySelectedTopLevelPageKey?: string;
            onChange: (values: unknown) => void;
            onTopLevelPageChange: (pageKey: string | undefined) => void;
            paneRef: React.ForwardedRef<unknown>;
        }) => (
            <div>
                {/* Config-R reports the page it shows; these stand for the user choosing one. */}
                <button
                    data-testid="show-subscription-page"
                    onClick={() => props.onTopLevelPageChange("subscription")}
                />
                <button
                    data-testid="show-advanced-page"
                    onClick={() => props.onTopLevelPageChange("advanced")}
                />
                {/* Config-r reads initialValues and the page to show only as it mounts, so tests check what it was given. */}
                <MockMountedWith
                    collectionName={props.initialValues.advanced.collectionName}
                    pageKey={props.initiallySelectedTopLevelPageKey}
                />
                <MockShownPage
                    paneRef={props.paneRef}
                    initialPageKey={props.initiallySelectedTopLevelPageKey}
                />
                <button
                    data-testid="change-restart-value"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            frontBackMatter: {
                                ...props.initialValues.frontBackMatter,
                                xmatter: "Device",
                            },
                        })
                    }
                />
                <button
                    data-testid="add-third-language"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            languages: {
                                ...props.initialValues.languages,
                                language3: {
                                    ...props.initialValues.languages.language1,
                                    tag: "es",
                                },
                            },
                        })
                    }
                />{" "}
                <button
                    data-testid="add-sign-language"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            frontBackMatter: {
                                ...props.initialValues.frontBackMatter,
                                showQrCode: true,
                                qrcodeCaption: "Books in {0}, free:",
                            },
                            languages: {
                                ...props.initialValues.languages,
                                signLanguage: {
                                    tag: "ase",
                                    name: "American Sign Language",
                                    isCustomName: false,
                                },
                            },
                        })
                    }
                />
                <button
                    data-testid="change-language1"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            languages: {
                                ...props.initialValues.languages,
                                language1: {
                                    ...props.initialValues.languages.language1,
                                    tag: "fr",
                                    name: "French",
                                },
                            },
                        })
                    }
                />
                <button
                    data-testid="type-letters"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            readerTools: {
                                ...props.initialValues.readerTools,
                                letters: " a,b\nc   ch ",
                            },
                        })
                    }
                />
                <button
                    data-testid="change-other-value"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            advanced: {
                                ...props.initialValues.advanced,
                                collectionName: "Renamed",
                            },
                        })
                    }
                />
                <button
                    data-testid="show-qr-code-with-caption"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            frontBackMatter: {
                                ...props.initialValues.frontBackMatter,
                                showQrCode: true,
                                qrcodeCaption: "Books in {0}, free:",
                            },
                        })
                    }
                />
                <button
                    data-testid="pad-country"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            frontBackMatter: {
                                ...props.initialValues.frontBackMatter,
                                country: "  Kenya ",
                            },
                        })
                    }
                />
                <button
                    data-testid="pad-collection-name"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            advanced: {
                                ...props.initialValues.advanced,
                                collectionName: ` ${props.initialValues.advanced.collectionName}  `,
                            },
                        })
                    }
                />
                <button
                    data-testid="choose-no-bookshelf"
                    onClick={() =>
                        props.onChange({
                            ...props.initialValues,
                            bloomLibrary: { defaultBookshelf: "" },
                        })
                    }
                />
                {props.children}
            </div>
        ),
    ),
    ConfigrPage: (
        props: React.PropsWithChildren<{ pageKey: string; topLevel?: boolean }>,
    ) => {
        // The real ConfigrPage throws (and blanks the whole UI) unless every child is a group or
        // a static block. Like it, this passes over empty children (a false from a condition).
        React.Children.toArray(props.children).forEach((child) => {
            if (
                !React.isValidElement(child) ||
                (child.type !== MockConfigrGroup &&
                    child.type !== MockConfigrStatic)
            ) {
                throw new Error(
                    `ConfigrPage "${props.pageKey}" has a child that is neither a ConfigrGroup nor a ConfigrStatic`,
                );
            }
        });
        // A page that is not top level is a sub-page, reached from a row of the page it is in.
        return (
            <div
                data-testid="configr-page"
                data-page-key={props.pageKey}
                data-top-level={props.topLevel ? "true" : undefined}
            >
                {props.children}
            </div>
        );
    },
    ConfigrGroup: MockConfigrGroup,
    ConfigrStatic: MockConfigrStatic,
    ConfigrBoolean: (props: { path: string; disabled?: boolean }) => (
        <input
            type="checkbox"
            data-testid="configr-boolean"
            data-path={props.path}
            disabled={props.disabled}
        />
    ),
    ConfigrSelect: (props: {
        path: string;
        disabled?: boolean;
        description?: string;
        options: { value: string | number; label?: string }[];
    }) => (
        <div>
            <select
                data-testid="configr-select"
                data-path={props.path}
                disabled={props.disabled}
            >
                {props.options.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </select>
            {props.description && (
                <div data-testid="configr-select-description">
                    {props.description}
                </div>
            )}
        </div>
    ),
    ConfigrInput: (props: {
        path: string;
        disabled?: boolean;
        description?: string;
    }) => (
        <div>
            <input
                type="text"
                data-testid="configr-input"
                data-path={props.path}
                disabled={props.disabled}
            />
            {/* Like Config-R, shows only the description: Config-R ignores overrideDescription
                unless an overrideValue is given too. */}
            {props.description && (
                <div data-testid="configr-input-description">
                    {props.description}
                </div>
            )}
        </div>
    ),
    // The page's own controls (language, font) are not shown; tests check which values have one.
    ConfigrCustomObjectInput: (props: { path: string }) => (
        <div data-testid="configr-custom" data-path={props.path} />
    ),
    ConfigrCustomStringInput: (props: { path: string }) => (
        <div data-testid="configr-custom" data-path={props.path} />
    ),
}));

// The language chooser opens only when the user clicks Change, which these tests do not.
vi.mock("./LanguageChooserDialog", () => ({
    LanguageChooserDialog: () => null,
}));

import { CollectionSettingsDialog } from "./CollectionSettingsDialog";

describe("CollectionSettingsDialog", () => {
    let container: HTMLDivElement;

    const renderDialog = async () => {
        await act(async () => {
            renderRoot(<CollectionSettingsDialog />, container);
        });
    };

    const click = (testId: string) => {
        const button = container.querySelector(
            `[data-testid="${testId}"]`,
        ) as HTMLButtonElement;
        if (!button) {
            throw new Error(`No element with data-testid="${testId}"`);
        }
        act(() => {
            button.click();
        });
    };

    // The dialog defers the state update from Config-r's onChange into a zero-length timeout
    // (Config-r can call onChange while rendering), so tests that check the resulting UI have to
    // let that timeout run. It is a flush, not a delay: timers of equal length run in order.
    const flushDeferredChange = async () => {
        await act(async () => {
            await new Promise<void>((resolve) => {
                window.setTimeout(resolve, 0);
            });
        });
    };

    const okButtonLabel = () =>
        (container.querySelector('[data-testid="dialog-ok"]') as HTMLElement)
            .textContent;

    // Answers GET collection/settings with the given response, and the pages' own GETs with their
    // test data.
    const respondWith = (response: ICollectionSettingsReply) => {
        mockGet.mockImplementation(
            (url: string, successCallback: (r: unknown) => void) => {
                switch (url) {
                    case "collection/settings":
                        successCallback({ data: response });
                        break;
                    // OnlineServicesGroup.test.tsx tests what these do.
                    case "serviceKeys/services":
                    case "fonts/metadata":
                        successCallback({ data: [] });
                        break;
                    default:
                        throw new Error(`The test did not expect GET ${url}`);
                }
            },
        );
    };

    beforeEach(() => {
        container = document.createElement("div");
        document.body.appendChild(container);
        dialogState.open = true;
        dialogState.openingEvent = {};
        teamCollectionFeature.loaded = true;
        teamCollectionFeature.enabled = true;
        enterpriseBookshelves.shelves = [];
        enterpriseBookshelves.error = false;
        tableFeature.loaded = true;
        tableFeature.enabled = true;
        assistantFeature.loaded = true;
        assistantFeature.enabled = true;
        mockGet.mockReset();
        respondWith(settingsResponse);
        mockUseApiObject.mockReset();
        mockUseApiObject.mockReturnValue({
            html: '<div class="bloom-branding-wrapper">badge</div>',
        });
        mockPostJson.mockReset();
        mockPostJson.mockImplementation(
            (
                _url: string,
                _data: unknown,
                successCallback?: (r: unknown) => void,
            ) => {
                successCallback?.({});
            },
        );
        mockCloseDialog.mockReset();
    });

    afterEach(() => {
        unmountRoot(container);
        container.remove();
        document.body.innerHTML = "";
    });

    it("closes, so Settings can open it again, when Bloom cannot send the settings", async () => {
        const failure = new Error("the settings request failed");
        let reported: unknown;
        mockGet.mockImplementation(
            (
                url: string,
                _success: unknown,
                errorCallback: (error: unknown) => void,
            ) => {
                expect(url).toBe("collection/settings");
                try {
                    errorCallback(failure);
                } catch (error) {
                    reported = error;
                }
            },
        );
        expect(mockCloseDialog).not.toHaveBeenCalled();

        await renderDialog();

        expect(mockCloseDialog).toHaveBeenCalledTimes(1);
        // Rethrown, so bloomApi still reports it.
        expect(reported).toBe(failure);
    });

    it("asks for the settings when it opens and shows the seven pages", async () => {
        respondWith({
            ...settingsResponse,
            values: {
                ...initialValues,
                experimental: { "team-collections": true, tables: false },
            },
        });
        await renderDialog();

        expect(mockGet).toHaveBeenCalledWith(
            "collection/settings",
            expect.any(Function),
            expect.any(Function),
        );
        expect(
            Array.from(
                container.querySelectorAll(
                    '[data-testid="configr-page"][data-top-level]',
                ),
            ).map((page) => page.getAttribute("data-page-key")),
        ).toEqual([
            "languages",
            "frontBackMatter",
            "subscription",
            "teamCollection",
            "bloomLibrary",
            "advanced",
            "experimental",
        ]);
    });

    it("posts the values once and closes when OK is clicked", async () => {
        await renderDialog();
        expect(mockPostJson).not.toHaveBeenCalled();

        click("dialog-ok");

        expect(mockPostJson).toHaveBeenCalledTimes(1);
        expect(mockPostJson).toHaveBeenCalledWith(
            "collection/settings",
            { values: initialValues, restartRequired: false },
            expect.any(Function),
            expect.any(Function),
        );
        expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    });

    it("posts the edited values, flagged for a restart, when a restart value changed", async () => {
        await renderDialog();

        click("change-restart-value");
        await flushDeferredChange();
        click("dialog-ok");

        expect(mockPostJson).toHaveBeenCalledTimes(1);
        expect(mockPostJson.mock.calls[0][1]).toEqual({
            values: {
                ...initialValues,
                frontBackMatter: {
                    ...initialValues.frontBackMatter,
                    xmatter: "Device",
                },
            },
            restartRequired: true,
        });
    });

    it("flags a restart when a third language is added", async () => {
        await renderDialog();
        expect(initialValues.languages.language3).toBeNull();

        click("add-third-language");
        await flushDeferredChange();
        click("dialog-ok");

        expect(mockPostJson.mock.calls[0][1].restartRequired).toBe(true);
    });
    it("cancels without posting the values", async () => {
        await renderDialog();

        click("dialog-cancel");

        expect(mockPostJson).not.toHaveBeenCalled();
        expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    });

    it("does not post again if OK is clicked a second time while the save is in flight", async () => {
        // The save is only reported back when we say so, so the dialog is still mid-save
        // for the second click. A second POST would save (and perhaps restart Bloom) again.
        let reportSaved: (() => void) | undefined;
        mockPostJson.mockImplementation(
            (
                _url: string,
                _data: unknown,
                successCallback?: (r: unknown) => void,
            ) => {
                reportSaved = () => successCallback?.({});
            },
        );
        await renderDialog();

        click("dialog-ok");
        expect(mockPostJson).toHaveBeenCalledTimes(1);
        if (!reportSaved) {
            throw new Error(
                "The dialog did not post at all; the rest of this test proves nothing.",
            );
        }

        click("dialog-ok");

        expect(mockPostJson).toHaveBeenCalledTimes(1);
    });

    it("shows Bloom's message and stays open when Bloom refuses the save with 403, and clears it on the next try", async () => {
        const kMessage =
            "Bloom could not save. See <a href='https://docs.bloomlibrary.org/windows-file-permissions'>https://docs.bloomlibrary.org/windows-file-permissions</a>.";
        mockPostJson.mockImplementation(
            (
                _url: string,
                _data: unknown,
                _successCallback?: (r: unknown) => void,
                errorCallback?: (r: unknown) => void,
            ) => {
                act(() => {
                    errorCallback?.({
                        response: { status: 403, data: kMessage },
                    });
                });
            },
        );
        await renderDialog();

        click("dialog-ok");

        const message = container.querySelector(
            '[data-testid="collection-settings-save-failed"]',
        );
        expect(message?.textContent).toBe(
            "Bloom could not save. See https://docs.bloomlibrary.org/windows-file-permissions.",
        );
        expect(message?.querySelector("a")?.getAttribute("href")).toBe(
            "https://docs.bloomlibrary.org/windows-file-permissions",
        );
        expect(mockCloseDialog).not.toHaveBeenCalled();
        // OK is enabled again, so the person can try again.
        expect(
            (
                container.querySelector(
                    '[data-testid="dialog-ok"]',
                ) as HTMLButtonElement
            ).disabled,
        ).toBe(false);

        // The next try clears the message; this time the save goes through and the dialog closes.
        mockPostJson.mockImplementation(
            (
                _url: string,
                _data: unknown,
                successCallback?: (r: unknown) => void,
            ) => {
                act(() => {
                    successCallback?.({});
                });
            },
        );
        click("dialog-ok");
        expect(
            container.querySelector(
                '[data-testid="collection-settings-save-failed"]',
            ),
        ).toBeNull();
        expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    });

    it("passes any other failed save on to Bloom's error reporting, showing no message", async () => {
        const error = { response: { status: 503, data: "Error in url" } };
        let thrown: unknown;
        mockPostJson.mockImplementation(
            (
                _url: string,
                _data: unknown,
                _successCallback?: (r: unknown) => void,
                errorCallback?: (r: unknown) => void,
            ) => {
                act(() => {
                    try {
                        errorCallback?.(error);
                    } catch (e) {
                        thrown = e;
                    }
                });
            },
        );
        await renderDialog();

        click("dialog-ok");

        expect(thrown).toBe(error);
        expect(
            container.querySelector(
                '[data-testid="collection-settings-save-failed"]',
            ),
        ).toBeNull();
    });

    it("starts a later open from freshly fetched values, not the previous open's", async () => {
        await renderDialog();
        expect(
            container.querySelector('[data-testid="initial-collection-name"]')
                ?.textContent,
        ).toBe("Test Collection");

        // Close it. Config-r captures initialValues when its pane mounts, so the pane has to go
        // away when the dialog closes rather than linger holding the old values.
        dialogState.open = false;
        await renderDialog();
        expect(
            container.querySelector('[data-testid="initial-collection-name"]'),
        ).toBeNull();

        // Re-open against a collection whose name has since changed.
        respondWith({
            ...settingsResponse,
            values: {
                ...initialValues,
                advanced: {
                    ...initialValues.advanced,
                    collectionName: "Renamed Collection",
                },
            },
        });
        dialogState.open = true;
        await renderDialog();

        expect(
            container.querySelector('[data-testid="initial-collection-name"]')
                ?.textContent,
        ).toBe("Renamed Collection");
    });

    it("shows only the reason and a Close button when the user may not edit", async () => {
        respondWith({
            notAllowedMessage:
                "You must be an administrator to change collection settings",
        });

        await renderDialog();

        expect(
            container.querySelector('[data-testid="not-allowed-message"]')
                ?.textContent,
        ).toBe("You must be an administrator to change collection settings");
        expect(
            container.querySelectorAll('[data-testid="configr-page"]').length,
        ).toBe(0);
        expect(container.querySelector('[data-testid="dialog-ok"]')).toBeNull();

        click("dialog-close");
        expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    });

    it("relabels OK as Restart only when a restart-path value changes", async () => {
        await renderDialog();
        expect(okButtonLabel()).toBe("OK");

        click("change-other-value");
        await flushDeferredChange();
        expect(okButtonLabel()).toBe("OK");

        click("change-restart-value");
        await flushDeferredChange();

        expect(okButtonLabel()).toBe("Restart");
    });

    it("ignores spaces around the collection name, both for Restart and in what it saves", async () => {
        respondWith({
            ...settingsResponse,
            restartPaths: [
                ...settingsResponse.restartPaths,
                "advanced.collectionName",
            ],
        });
        await renderDialog();

        click("pad-collection-name");
        await flushDeferredChange();
        // A name that differs only by spaces is no rename, so OK stays OK.
        expect(okButtonLabel()).toBe("OK");
        click("dialog-ok");

        expect(mockPostJson).toHaveBeenCalledTimes(1);
        expect(mockPostJson.mock.calls[0][1]).toEqual({
            values: initialValues,
            restartRequired: false,
        });
    });

    it("trims any text the user edited, on any page, when it saves", async () => {
        expect(initialValues.frontBackMatter.country).toBe("");
        await renderDialog();

        click("pad-country");
        await flushDeferredChange();
        click("dialog-ok");

        expect(mockPostJson.mock.calls[0][1].values).toEqual({
            ...initialValues,
            frontBackMatter: {
                ...initialValues.frontBackMatter,
                country: "Kenya",
            },
        });
    });

    it("does not rename a collection whose name already has a leading space when it saves", async () => {
        const spacedValues: ICollectionSettingsValues = {
            ...initialValues,
            advanced: {
                ...initialValues.advanced,
                collectionName: " Spaced Books",
            },
        };
        respondWith({
            ...settingsResponse,
            values: spacedValues,
            restartPaths: [
                ...settingsResponse.restartPaths,
                "advanced.collectionName",
            ],
        });
        await renderDialog();
        expect(okButtonLabel()).toBe("OK");

        click("dialog-ok");

        // The name goes back exactly as it was, so C# sees no rename.
        expect(mockPostJson.mock.calls[0][1]).toEqual({
            values: spacedValues,
            restartRequired: false,
        });
    });

    it("lets the user remove a leading space the collection name already has", async () => {
        const spacedValues: ICollectionSettingsValues = {
            ...initialValues,
            advanced: {
                ...initialValues.advanced,
                collectionName: " Spaced Books",
            },
        };
        respondWith({
            ...settingsResponse,
            values: spacedValues,
            restartPaths: [
                ...settingsResponse.restartPaths,
                "advanced.collectionName",
            ],
        });
        await renderDialog();

        // Any edit of the name; the posted name is then trimmed.
        click("pad-collection-name");
        await flushDeferredChange();
        expect(okButtonLabel()).toBe("Restart");
        click("dialog-ok");

        expect(
            mockPostJson.mock.calls[0][1].values.advanced.collectionName,
        ).toBe("Spaced Books");
        expect(mockPostJson.mock.calls[0][1].restartRequired).toBe(true);
    });

    describe("Languages page", () => {
        // Every element on the page, including those on its languages' "More" pages.
        const pageElements = (selector: string) =>
            Array.from(
                container.querySelectorAll(
                    `[data-testid="configr-page"][data-page-key="languages"] ${selector}`,
                ),
            ) as HTMLElement[];

        const moreElement = (languageNumber: number, selector: string) =>
            container.querySelector(
                `[data-testid="configr-page"][data-page-key="language${languageNumber}More"] ${selector}`,
            ) as HTMLElement | null;

        const lettersBox = () => {
            const box = moreElement(
                1,
                '[data-path="readerTools.letters"]',
            ) as HTMLInputElement | null;
            if (!box) {
                throw new Error(
                    "Language 1's More page has no box for the alphabet",
                );
            }
            return box;
        };

        it("has rows for each language, and settings only for the languages the collection has", async () => {
            expect(initialValues.languages.language3).toBeNull();
            expect(initialValues.languages.signLanguage).toBeNull();
            await renderDialog();

            // A language the collection lacks still has its language row, from which to set one.
            for (const path of [
                "languages.language1",
                "languages.language2",
                "languages.language3",
                "languages.signLanguage",
            ]) {
                expect(
                    pageElements(`[data-path="${path}"]`),
                    `a control for ${path}`,
                ).toHaveLength(1);
            }
            // The font is on the language's card and again on its More page.
            for (const languageNumber of [1, 2]) {
                const fontSelector = `[data-path="languages.language${languageNumber}.fontName"]`;
                expect(
                    pageElements(fontSelector),
                    `a font control for language ${languageNumber} on its card and on More`,
                ).toHaveLength(2);
                expect(
                    moreElement(languageNumber, fontSelector),
                ).not.toBeNull();
            }
            expect(
                pageElements('[data-path="languages.language3.fontName"]'),
            ).toHaveLength(0);
            expect(moreElement(1, "*")).not.toBeNull();
            expect(moreElement(2, "*")).not.toBeNull();
            expect(moreElement(3, "*")).toBeNull();

            click("add-third-language");
            await flushDeferredChange();

            expect(
                pageElements('[data-path="languages.language3.fontName"]'),
            ).toHaveLength(2);
            expect(
                moreElement(
                    3,
                    '[data-path="languages.language3.isRightToLeft"]',
                ),
            ).not.toBeNull();
        });

        it("offers the alphabet and sentence punctuation only for the first language", async () => {
            await renderDialog();

            expect(pageElements('[data-path="readerTools.letters"]')).toEqual([
                lettersBox(),
            ]);
            expect(
                pageElements('[data-path="readerTools.sentencePunct"]'),
            ).toHaveLength(1);
            expect(
                moreElement(2, '[data-path="readerTools.letters"]'),
            ).toBeNull();
        });

        it("does not let the user edit the alphabet while changing the first language", async () => {
            await renderDialog();
            expect(lettersBox().disabled).toBe(false);

            click("change-language1");
            await flushDeferredChange();

            expect(lettersBox().disabled).toBe(true);
            expect(
                moreElement(
                    1,
                    '[data-path="readerTools.sentencePunct"]',
                )?.hasAttribute("disabled"),
            ).toBe(true);
            expect(
                moreElement(1, '[data-testid="configr-input-description"]')
                    ?.textContent,
            ).toContain("belong to the language you are replacing");
        });

        it("does not let the user edit the alphabet when its file is damaged", async () => {
            respondWith({
                ...settingsResponse,
                values: {
                    ...initialValues,
                    readerTools: {
                        letters: "",
                        sentencePunct: "",
                        isUnreadable: true,
                    },
                },
            });
            await renderDialog();

            expect(lettersBox().disabled).toBe(true);
            expect(
                moreElement(1, '[data-testid="configr-input-description"]')
                    ?.textContent,
            ).toContain("cannot read the reader tools' settings file");
        });

        it("tidies an alphabet the user typed when it saves", async () => {
            await renderDialog();

            click("type-letters");
            await flushDeferredChange();
            click("dialog-ok");

            expect(
                mockPostJson.mock.calls[0][1].values.readerTools.letters,
            ).toBe("a b c ch");
        });

        it("leaves an alphabet the user did not touch exactly as it was", async () => {
            expect(initialValues.readerTools.letters).toBe("a  b,c");
            await renderDialog();

            click("dialog-ok");

            expect(
                mockPostJson.mock.calls[0][1].values.readerTools.letters,
            ).toBe("a  b,c");
        });

        it("offers the page numbering styles Bloom knows, once, on the first language's More page", async () => {
            await renderDialog();

            const selector = '[data-path="languages.pageNumberStyle"]';
            expect(pageElements(selector).length).toBe(1);
            expect(moreElement(2, selector)).toBeNull();
            const select = moreElement(1, selector) as HTMLSelectElement;
            expect(select).not.toBeNull();
            expect(
                Array.from(select.options).map((option) => option.value),
            ).toEqual(["Decimal", "Devanagari"]);
        });
    });

    describe("Front & Back Matter page", () => {
        const pageElement = (selector: string) =>
            container.querySelector(
                `[data-testid="configr-page"][data-page-key="frontBackMatter"] ${selector}`,
            ) as HTMLElement | null;

        const styleSelect = () => {
            const select = pageElement(
                '[data-path="frontBackMatter.xmatter"]',
            ) as HTMLSelectElement | null;
            if (!select) {
                throw new Error(
                    "The Front & Back Matter page has no Style list",
                );
            }
            return select;
        };

        const styleChoices = () =>
            Array.from(styleSelect().options).map((option) => [
                option.value,
                option.textContent,
            ]);

        // The parameters of the latest request for the badge preview's HTML.
        const badgeRequest = () => {
            const url = mockUseApiObject.mock.lastCall?.[0] as
                | string
                | undefined;
            if (!url) throw new Error("The page never asked for the badge");
            return new URLSearchParams(url.split("?")[1]);
        };

        const captionBox = () => {
            const box = pageElement(
                '[data-path="frontBackMatter.qrcodeCaption"]',
            ) as HTMLInputElement | null;
            if (!box) {
                throw new Error(
                    "The Front & Back Matter page has no Caption box",
                );
            }
            return box;
        };

        it("offers the packs, and describes the one chosen", async () => {
            expect(initialValues.frontBackMatter.xmatter).toBe("Traditional");

            await renderDialog();

            expect(styleChoices()).toEqual([
                ["Traditional", "Traditional"],
                ["Device", "Device"],
            ]);
            expect(styleSelect().disabled).toBe(false);
            expect(
                pageElement('[data-testid="configr-select-description"]')
                    ?.textContent,
            ).toBe("Title page and credits page inside the covers.");

            click("change-restart-value");
            await flushDeferredChange();

            expect(
                pageElement('[data-testid="configr-select-description"]')
                    ?.textContent,
            ).toBe("Made for reading on phones.");
        });

        it("disables the list when the branding chooses the pack", async () => {
            respondWith({
                ...settingsResponse,
                xmatterPacks: [settingsResponse.xmatterPacks[0]],
                xmatterChosenByBranding: true,
            });

            await renderDialog();

            expect(styleChoices()).toEqual([["Traditional", "Traditional"]]);
            expect(styleSelect().disabled).toBe(true);
        });

        it("asks for the plain badge, and disables the caption, when QR codes are off", async () => {
            expect(initialValues.frontBackMatter.showQrCode).toBe(false);

            await renderDialog();

            expect(captionBox().disabled).toBe(true);
            expect(badgeRequest().get("showQrCode")).toBe("false");
        });

        it("shows the badge HTML that C# builds", async () => {
            await renderDialog();

            expect(
                pageElement(
                    '[data-testid="qr-code-badge-preview"] .bloom-branding-wrapper',
                )?.textContent,
            ).toBe("badge");
        });

        it("asks for the badge with the QR code and the caption as typed", async () => {
            await renderDialog();

            click("show-qr-code-with-caption");
            await flushDeferredChange();

            expect(captionBox().disabled).toBe(false);
            const request = badgeRequest();
            expect(request.get("showQrCode")).toBe("true");
            expect(request.get("caption")).toBe("Books in {0}, free:");
            expect(request.get("tag")).toBe("xkal");
            expect(request.get("languageName")).toBe("Kalaba");
        });

        it("names the sign language on the badge when the collection has one, as books do", async () => {
            respondWith({
                ...settingsResponse,
                values: {
                    ...initialValues,
                    languages: {
                        ...initialValues.languages,
                        signLanguage: {
                            tag: "ase",
                            name: "American Sign Language",
                            isCustomName: false,
                        },
                    },
                    frontBackMatter: {
                        ...initialValues.frontBackMatter,
                        showQrCode: true,
                    },
                },
            });

            await renderDialog();

            const request = badgeRequest();
            expect(request.get("tag")).toBe("ase");
            expect(request.get("languageName")).toBe("American Sign Language");
        });

        it("asks for the badge of a sign language the user has added but not saved", async () => {
            expect(initialValues.languages.signLanguage).toBeNull();
            respondWith({
                ...settingsResponse,
                values: {
                    ...initialValues,
                    frontBackMatter: {
                        ...initialValues.frontBackMatter,
                        showQrCode: true,
                    },
                },
            });
            await renderDialog();
            expect(badgeRequest().get("tag")).toBe("xkal");

            click("add-sign-language");
            await flushDeferredChange();

            const request = badgeRequest();
            expect(request.get("tag")).toBe("ase");
            expect(request.get("languageName")).toBe("American Sign Language");
        });

        it("asks for an untouched caption of only spaces as it is, since that is saved and books show it", async () => {
            respondWith({
                ...settingsResponse,
                values: {
                    ...initialValues,
                    frontBackMatter: {
                        ...initialValues.frontBackMatter,
                        showQrCode: true,
                        qrcodeCaption: "  ",
                    },
                },
            });

            await renderDialog();

            expect(badgeRequest().get("caption")).toBe("  ");
        });
    });

    it("asks Help for the topic of the page Config-R says is showing", async () => {
        const helpTopic = () =>
            container
                .querySelector('[data-testid="dialog-help"]')
                ?.getAttribute("data-help-id");
        await renderDialog();
        expect(helpTopic()).toBe(
            "User_Interface/Dialog_boxes/Collection_Settings_dialog_box.htm",
        );

        click("show-subscription-page");
        expect(helpTopic()).toBe(
            "Tasks/Basic_tasks/Enter_Subscription_Code.htm",
        );

        click("show-advanced-page");
        expect(helpTopic()).toBe(
            "User_Interface/Dialog_boxes/Collection_Settings_dialog_box.htm",
        );
    });

    it("offers Help even when the user may not edit the settings", async () => {
        respondWith({ notAllowedMessage: "You must be an administrator" });
        await renderDialog();

        expect(
            container
                .querySelector('[data-testid="dialog-help"]')
                ?.getAttribute("data-help-id"),
        ).toBe(
            "User_Interface/Dialog_boxes/Collection_Settings_dialog_box.htm",
        );
    });

    describe("when the person came to connect an online service", () => {
        const accepted = { problem: null, amountLeft: "US$9.50" };
        const heard = vi.fn();
        const handleClosed = (event: Event) =>
            heard((event as CustomEvent).detail);

        beforeEach(async () => {
            heard.mockReset();
            document.addEventListener("CollectionSettingsClosed", handleClosed);
            respondWith(settingsResponse);
            const answer = mockGet.getMockImplementation()!;
            mockGet.mockImplementation((url, callback) =>
                url === "serviceKeys/services"
                    ? callback({
                          data: [
                              {
                                  id: "OpenRouter",
                                  name: "OpenRouter",
                                  purpose: "",
                                  creditLeft: "{0}",
                                  steps: [],
                                  isConnected: false,
                              },
                          ],
                      })
                    : answer(url, callback),
            );
            // jsdom has no layout, so it lacks this.
            Element.prototype.scrollIntoView = vi.fn();
            dialogState.openingEvent = {
                initialPageKey: "advanced",
                serviceToConnect: "OpenRouter",
            };
            await renderDialog();
        });
        afterEach(() =>
            document.removeEventListener(
                "CollectionSettingsClosed",
                handleClosed,
            ),
        );

        const enterKey = async (
            reply: Promise<unknown> = Promise.resolve({ data: accepted }),
        ) => {
            mockPostJson.mockReturnValueOnce(reply);
            const box = container.querySelector<HTMLInputElement>(
                'input[type="password"]',
            )!;
            act(() => {
                // React only notices a change that goes through the browser's own setter.
                Object.getOwnPropertyDescriptor(
                    HTMLInputElement.prototype,
                    "value",
                )!.set!.call(box, "my-key");
                box.dispatchEvent(new Event("input", { bubbles: true }));
            });
            await act(async () => {
                box.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        key: "Enter",
                        bubbles: true,
                    }),
                );
            });
        };

        it.each(["dialog-ok", "dialog-cancel"])(
            "stays open when the service accepts the key, and tells about it after %s",
            async (button) => {
                await enterKey();
                expect(mockCloseDialog).not.toHaveBeenCalled();
                expect(heard).not.toHaveBeenCalled();
                click(button);
                expect(mockCloseDialog).toHaveBeenCalledOnce();
                expect(heard.mock.calls).toEqual([[{ OpenRouter: accepted }]]);
            },
        );

        it("tells that nothing was connected when it closes without a key", () => {
            click("dialog-cancel");
            expect(heard.mock.calls).toEqual([[{}]]);
        });

        it("tells about a key that the service accepts only after the dialog has closed", async () => {
            let answer: (reply: unknown) => void = () => {};
            await enterKey(new Promise((resolve) => (answer = resolve)));
            click("dialog-cancel");
            expect(heard.mock.calls).toEqual([[{}]]);
            act(() => unmountRoot(container));
            await act(async () => answer({ data: accepted }));
            expect(heard.mock.calls).toEqual([
                [{}],
                [{ OpenRouter: accepted }],
            ]);
        });

        it("tells nothing when Bloom is about to open the collection again", async () => {
            await enterKey();
            click("change-restart-value");
            click("dialog-ok");
            expect(mockCloseDialog).toHaveBeenCalledOnce();
            expect(heard).not.toHaveBeenCalled();
        });
    });

    describe("Advanced page", () => {
        const advancedPageElement = (selector: string) =>
            container.querySelector(
                `[data-testid="configr-page"][data-page-key="advanced"] ${selector}`,
            ) as HTMLInputElement | null;

        const collectionNameBox = () => {
            const box = advancedPageElement(
                '[data-path="advanced.collectionName"]',
            );
            if (!box) {
                throw new Error("The Advanced page has no Collection Name box");
            }
            return box;
        };

        it("offers automatic updating", async () => {
            await renderDialog();

            expect(
                advancedPageElement('[data-path="advanced.autoUpdate"]'),
            ).not.toBeNull();
        });

        it("lets the user rename a collection that is not a Team Collection", async () => {
            expect(settingsResponse.isTeamCollection).toBe(false);

            await renderDialog();

            expect(collectionNameBox().disabled).toBe(false);
            expect(
                advancedPageElement(
                    '[data-testid="configr-input-description"]',
                ),
            ).toBeNull();
        });

        it("will not let a Team Collection be renamed, and says why", async () => {
            respondWith({ ...settingsResponse, isTeamCollection: true });

            await renderDialog();

            expect(collectionNameBox().disabled).toBe(true);
            expect(
                advancedPageElement('[data-testid="configr-input-description"]')
                    ?.textContent,
            ).toBe(
                "The collection name cannot be changed because this is a Team Collection. Contact the Bloom team for more information.",
            );
        });
    });

    describe("Bloom Library page", () => {
        const bloomLibraryPageElement = (selector: string) =>
            container.querySelector(
                `[data-testid="configr-page"][data-page-key="bloomLibrary"] ${selector}`,
            );

        const bookshelfSelect = () => {
            const select = bloomLibraryPageElement(
                '[data-path="bloomLibrary.defaultBookshelf"]',
            ) as HTMLSelectElement | null;
            if (!select) {
                throw new Error("The Bloom Library page has no bookshelf list");
            }
            return select;
        };

        const bookshelfChoices = () =>
            Array.from(bookshelfSelect().options).map((option) => [
                option.value,
                option.textContent,
            ]);

        const respondWithSavedBookshelf = (defaultBookshelf: string) => {
            respondWith({
                ...settingsResponse,
                values: {
                    ...initialValues,
                    bloomLibrary: { defaultBookshelf },
                },
                restartPaths: [
                    ...settingsResponse.restartPaths,
                    "bloomLibrary.defaultBookshelf",
                ],
            });
        };

        it("offers None and the subscription's bookshelves, with the subscription badge", async () => {
            enterpriseBookshelves.shelves = [
                { value: "shelf-a", label: "shelf-a", tooltip: "Shelf A" },
                { value: "shelf-b", label: "shelf-b", tooltip: "Shelf B" },
            ];

            await renderDialog();

            // "None" stands for the "" the collection stores, not the hook's "none".
            expect(bookshelfChoices()).toEqual([
                ["", "None"],
                ["shelf-a", "shelf-a"],
                ["shelf-b", "shelf-b"],
            ]);
            expect(bookshelfSelect().disabled).toBe(false);
            expect(
                bloomLibraryPageElement(
                    '[data-testid="subscription-badge"]',
                )?.getAttribute("data-feature"),
            ).toBe("Bookshelf");
        });

        it("disables the list when the subscription has no bookshelves", async () => {
            expect(enterpriseBookshelves.shelves).toEqual([]);

            await renderDialog();

            expect(bookshelfChoices()).toEqual([["", "None"]]);
            expect(bookshelfSelect().disabled).toBe(true);
        });

        it("keeps the saved bookshelf choosable when Bloom Library cannot be reached, and says so", async () => {
            enterpriseBookshelves.error = true;
            respondWithSavedBookshelf("saved-shelf");

            await renderDialog();

            expect(bookshelfChoices()).toEqual([
                ["", "None"],
                ["saved-shelf", "saved-shelf"],
            ]);
            expect(bookshelfSelect().disabled).toBe(false);
            expect(
                bloomLibraryPageElement(
                    '[data-testid="configr-select-description"]',
                )?.textContent,
            ).toBe(
                "Bloom could not reach the server to get the list of bookshelves.",
            );
        });

        it("restarts when the user changes the bookshelf, and saves None as no bookshelf", async () => {
            respondWithSavedBookshelf("saved-shelf");
            await renderDialog();
            expect(okButtonLabel()).toBe("OK");

            click("choose-no-bookshelf");
            await flushDeferredChange();
            expect(okButtonLabel()).toBe("Restart");
            click("dialog-ok");

            expect(mockPostJson.mock.calls[0][1]).toEqual({
                values: {
                    ...initialValues,
                    bloomLibrary: { defaultBookshelf: "" },
                },
                restartRequired: true,
            });
        });

        it("saves an unchanged bookshelf as it was, without a restart", async () => {
            respondWithSavedBookshelf("saved-shelf");
            await renderDialog();
            expect(okButtonLabel()).toBe("OK");

            click("dialog-ok");

            expect(mockPostJson.mock.calls[0][1]).toEqual({
                values: {
                    ...initialValues,
                    bloomLibrary: { defaultBookshelf: "saved-shelf" },
                },
                restartRequired: false,
            });
        });
    });

    describe("Subscription page", () => {
        const subscriptionPageElement = (testId: string) =>
            container.querySelector(
                `[data-testid="configr-page"][data-page-key="subscription"] [data-testid="${testId}"]`,
            );

        const respondWithSubscriptionRestart = (code: string) => {
            respondWith({
                ...settingsResponse,
                values: { ...initialValues, subscription: { code } },
                restartPaths: [
                    ...settingsResponse.restartPaths,
                    "subscription.code",
                ],
            });
        };

        it("shows the saved code, and no community invitation", async () => {
            await renderDialog();

            expect(
                subscriptionPageElement("subscription-code")?.textContent,
            ).toBe("Saved-Code-123456-7890");
            expect(subscriptionPageElement("community-invitation")).toBeNull();
        });

        it("invites a collection with no code to a community subscription", async () => {
            respondWithSubscriptionRestart("");

            await renderDialog();

            expect(
                subscriptionPageElement("community-invitation"),
            ).not.toBeNull();
        });

        it("saves the code as typed, trimmed, and restarts", async () => {
            respondWithSubscriptionRestart("Saved-Code-123456-7890");
            await renderDialog();
            expect(okButtonLabel()).toBe("OK");

            click("type-subscription-code");
            expect(
                subscriptionPageElement("subscription-code")?.textContent,
            ).toBe(" New-Code-654321-0987 ");
            expect(okButtonLabel()).toBe("Restart");
            click("dialog-ok");

            expect(mockPostJson.mock.calls[0][1]).toEqual({
                values: {
                    ...initialValues,
                    subscription: { code: "New-Code-654321-0987" },
                },
                restartRequired: true,
            });
        });

        it("keeps a typed code when another page's value changes", async () => {
            respondWithSubscriptionRestart("Saved-Code-123456-7890");
            await renderDialog();

            click("clear-subscription-code");
            // Config-R's values still carry the code it was given when the dialog opened.
            click("change-other-value");
            await flushDeferredChange();
            click("dialog-ok");

            expect(mockPostJson.mock.calls[0][1].values.subscription).toEqual({
                code: "",
            });
            expect(
                mockPostJson.mock.calls[0][1].values.advanced.collectionName,
            ).toBe("Renamed");
        });

        it("goes to the Subscription page, keeping the user's changes, when a badge in the open dialog asks for it", async () => {
            await renderDialog();
            const textOf = (testId: string) =>
                container.querySelector(`[data-testid="${testId}"]`)
                    ?.textContent;
            expect(textOf("shown-page")).toBe("");
            click("change-other-value");
            click("type-subscription-code");
            await flushDeferredChange();

            // What a subscription badge's click becomes: the dialog is launched again.
            dialogState.openingEvent = { initialPageKey: "subscription" };
            await renderDialog();
            expect(textOf("shown-page")).toBe("subscription");

            // The user goes back to another page, and a badge there asks again.
            click("user-shows-bloom-library");
            expect(textOf("shown-page")).toBe("bloomLibrary");
            dialogState.openingEvent = { initialPageKey: "subscription" };
            await renderDialog();
            expect(textOf("shown-page")).toBe("subscription");

            // The pane was never mounted again, so it is still editing the changed values.
            expect(textOf("initial-collection-name")).toBe("Test Collection");
            click("dialog-ok");
            expect(
                mockPostJson.mock.calls[0][1].values.advanced.collectionName,
            ).toBe("Renamed");
            expect(mockPostJson.mock.calls[0][1].values.subscription).toEqual({
                code: "New-Code-654321-0987",
            });
        });

        it("starts a later open from the saved code, not the one typed and cancelled", async () => {
            await renderDialog();
            click("type-subscription-code");
            click("dialog-cancel");
            expect(mockPostJson).not.toHaveBeenCalled();

            dialogState.open = false;
            await renderDialog();
            dialogState.open = true;
            await renderDialog();

            expect(
                subscriptionPageElement("subscription-code")?.textContent,
            ).toBe("Saved-Code-123456-7890");
        });
    });

    describe("Team Collection page", () => {
        const teamCollectionPageElement = (testId: string) =>
            container.querySelector(
                `[data-testid="configr-page"][data-page-key="teamCollection"] [data-testid="${testId}"]`,
            );
        const pageKeys = () =>
            Array.from(
                container.querySelectorAll('[data-testid="configr-page"]'),
            ).map((page) => page.getAttribute("data-page-key"));
        const okButton = () =>
            container.querySelector(
                '[data-testid="dialog-ok"]',
            ) as HTMLButtonElement;

        // A Team Collection with one administrator, whose administrators need a restart.
        const respondAsTeamCollection = () => {
            respondWith({
                ...settingsResponse,
                isTeamCollection: true,
                values: {
                    ...initialValues,
                    teamCollection: {
                        administrators: "boss@example.com",
                        createInFolder: "",
                    },
                },
                restartPaths: [
                    ...settingsResponse.restartPaths,
                    "teamCollection.administrators",
                ],
            });
        };

        // Not a Team Collection, with the feature on, so it can become one.
        const respondReadyToCreate = () => {
            respondWith({
                ...settingsResponse,
                values: {
                    ...initialValues,
                    experimental: { "team-collections": true, tables: false },
                },
                restartPaths: [
                    ...settingsResponse.restartPaths,
                    "teamCollection.createInFolder",
                ],
            });
        };

        it("is not offered while the feature is off and this is not a Team Collection", async () => {
            expect(initialValues.experimental["team-collections"]).toBe(false);
            expect(settingsResponse.isTeamCollection).toBe(false);

            await renderDialog();

            expect(pageKeys()).not.toContain("teamCollection");
            expect(pageKeys()).toContain("experimental");
        });

        it("is offered in a Team Collection even with the feature off", async () => {
            respondAsTeamCollection();

            await renderDialog();

            expect(pageKeys()).toContain("teamCollection");
            expect(
                teamCollectionPageElement("administrators")?.textContent,
            ).toBe("boss@example.com");
        });

        it("is not offered in a collection holding a book downloaded for editing", async () => {
            respondWith({
                ...settingsResponse,
                editingABlorgBook: true,
                values: {
                    ...initialValues,
                    experimental: { "team-collections": true, tables: false },
                },
            });

            await renderDialog();

            expect(pageKeys()).not.toContain("teamCollection");
        });

        it("saves the administrators as typed, trimmed, and restarts", async () => {
            respondAsTeamCollection();
            await renderDialog();
            expect(okButtonLabel()).toBe("OK");

            click("type-valid-administrators");
            expect(okButtonLabel()).toBe("Restart");
            click("dialog-ok");

            expect(mockPostJson.mock.calls[0][1]).toEqual({
                values: {
                    ...initialValues,
                    teamCollection: {
                        administrators: "a@example.com, b@example.com",
                        createInFolder: "",
                    },
                },
                restartRequired: true,
            });
        });

        it("will not save administrators that are not valid", async () => {
            respondAsTeamCollection();
            await renderDialog();
            expect(okButton().disabled).toBe(false);

            click("type-invalid-administrators");

            expect(okButton().disabled).toBe(true);
        });

        it("will not save administrators saved earlier under a looser rule until they are fixed", async () => {
            expect(administratorsAreValid("admin@intranet")).toBe(false);
            respondWith({
                ...settingsResponse,
                isTeamCollection: true,
                values: {
                    ...initialValues,
                    teamCollection: {
                        administrators: "admin@intranet",
                        createInFolder: "",
                    },
                },
            });

            await renderDialog();

            expect(okButton().disabled).toBe(true);
        });

        it("does not check the administrators of a collection that is not a Team Collection", async () => {
            respondReadyToCreate();
            expect(initialValues.teamCollection.administrators).toBe("");

            await renderDialog();

            expect(okButton().disabled).toBe(false);
        });

        it("saves at once, with the chosen folder, when the Create dialog's Create & Restart is pressed", async () => {
            respondReadyToCreate();
            await renderDialog();
            click("pad-country");
            await flushDeferredChange();
            expect(teamCollectionPageElement("create-dialog")).toBeNull();

            click("create-team-collection");
            expect(
                teamCollectionPageElement("create-dialog-folder")?.textContent,
            ).toBe(kDropboxFolder);
            expect(mockPostJson).not.toHaveBeenCalled();
            click("create-dialog-ok");

            expect(mockPostJson).toHaveBeenCalledTimes(1);
            const posted = mockPostJson.mock.calls[0][1];
            expect(posted.values.teamCollection).toEqual({
                administrators: "",
                createInFolder: kDropboxFolder,
            });
            // The other edits are saved with it.
            expect(posted.values.frontBackMatter.country).toBe("Kenya");
            expect(posted.restartRequired).toBe(true);
            expect(mockCloseDialog).toHaveBeenCalledTimes(1);
        });

        it("saves nothing if the Create dialog is cancelled", async () => {
            respondReadyToCreate();
            await renderDialog();

            click("create-team-collection");
            click("create-dialog-cancel");

            expect(teamCollectionPageElement("create-dialog")).toBeNull();
            expect(mockPostJson).not.toHaveBeenCalled();
            expect(okButtonLabel()).toBe("OK");
        });

        it("tells the panel when a new collection name is unsaved", async () => {
            respondReadyToCreate();
            await renderDialog();
            expect(
                teamCollectionPageElement("rename-unsaved")?.textContent,
            ).toBe("false");

            click("change-other-value");
            await flushDeferredChange();

            expect(
                teamCollectionPageElement("rename-unsaved")?.textContent,
            ).toBe("true");
        });

        it("does not count spaces typed around the name as a rename", async () => {
            respondReadyToCreate();
            await renderDialog();

            click("pad-collection-name");
            await flushDeferredChange();

            expect(
                teamCollectionPageElement("rename-unsaved")?.textContent,
            ).toBe("false");
        });
    });

    describe("Experimental page", () => {
        const teamCollectionsCheckbox = () => {
            const checkbox = container.querySelector(
                '[data-testid="configr-page"][data-page-key="experimental"] [data-path="experimental.team-collections"]',
            ) as HTMLInputElement | null;
            if (!checkbox) {
                throw new Error(
                    "The Experimental page has no Team Collections checkbox",
                );
            }
            return checkbox;
        };

        const tablesCheckbox = () => {
            const checkbox = container.querySelector(
                '[data-testid="configr-page"][data-page-key="experimental"] [data-path="experimental.tables"]',
            ) as HTMLInputElement | null;
            if (!checkbox) {
                throw new Error("The Experimental page has no Tables checkbox");
            }
            return checkbox;
        };

        it("offers Team Collections, with its subscription badge, when the tier allows it", async () => {
            await renderDialog();

            expect(teamCollectionsCheckbox().disabled).toBe(false);
            expect(
                container
                    .querySelector(
                        '[data-page-key="experimental"] [data-testid="subscription-badge"]',
                    )
                    ?.getAttribute("data-feature"),
            ).toBe("TeamCollection");
        });

        it("disables Team Collections when the tier does not include it", async () => {
            teamCollectionFeature.enabled = false;

            await renderDialog();

            expect(teamCollectionsCheckbox().disabled).toBe(true);
        });

        it("disables Team Collections until the subscription check has answered", async () => {
            teamCollectionFeature.loaded = false;

            await renderDialog();

            expect(teamCollectionsCheckbox().disabled).toBe(true);
        });

        it("will not let someone in a Team Collection turn the feature off", async () => {
            respondWith({
                ...settingsResponse,
                isTeamCollection: true,
                values: {
                    ...initialValues,
                    experimental: { "team-collections": true },
                },
            });

            await renderDialog();

            expect(teamCollectionsCheckbox().disabled).toBe(true);
        });

        it("lets someone in a Team Collection turn the feature on if it is off", async () => {
            respondWith({ ...settingsResponse, isTeamCollection: true });
            expect(initialValues.experimental["team-collections"]).toBe(false);

            await renderDialog();

            expect(teamCollectionsCheckbox().disabled).toBe(false);
        });

        const assistantCheckbox = () =>
            container.querySelector<HTMLInputElement>(
                '[data-testid="configr-page"][data-page-key="experimental"] [data-path="experimental.assistant"]',
            )!;

        it.each([
            ["offers the Assistant when the tier allows it", true, true, true],
            [
                "disables the Assistant when the tier does not include it",
                true,
                false,
                false,
            ],
            [
                "disables the Assistant until the subscription check has answered",
                false,
                true,
                false,
            ],
        ])("%s", async (_, loaded, enabled, isOffered) => {
            Object.assign(assistantFeature, { loaded, enabled });

            await renderDialog();

            expect(assistantCheckbox().disabled).toBe(!isOffered);
            expect(tablesCheckbox().disabled).toBe(false);
        });

        it("offers Tables, with its subscription badge, when the tier allows it", async () => {
            await renderDialog();

            expect(tablesCheckbox().disabled).toBe(false);
            const badgeFeatures = Array.from(
                container.querySelectorAll(
                    '[data-page-key="experimental"] [data-testid="subscription-badge"]',
                ),
            ).map((badge) => badge.getAttribute("data-feature"));
            expect(badgeFeatures).toContain("Table");
        });

        it("disables Tables when the tier does not include it", async () => {
            tableFeature.enabled = false;

            await renderDialog();

            expect(tablesCheckbox().disabled).toBe(true);
            expect(teamCollectionsCheckbox().disabled).toBe(false);
        });

        it("disables Tables until the subscription check has answered", async () => {
            tableFeature.loaded = false;

            await renderDialog();

            expect(tablesCheckbox().disabled).toBe(true);
        });
    });
});
