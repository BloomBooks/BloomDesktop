/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import * as React from "react";
import { useEffect, useState } from "react";
import type {
    AiAvailability,
    IGameThemeEditorHost,
} from "./host/IGameThemeEditorHost";
import {
    aiModels,
    aiScopes,
    AiScope,
    buildSystemPrompt,
    buildUserPrompt,
    kDefaultAiModel,
    kDefaultAiScope,
    parseAiThemeReply,
    variableNamesForScope,
} from "./aiTheme";
import { bloom } from "./bloomTheme";

/** One finished request, kept so the user can compare what each model produced and charged. */
interface AiRun {
    /** a stable key for the list, since runs are prepended. */
    id: number;
    modelLabel: string;
    costUsd: number | null;
    seconds: number;
    /** the model's own one-line note, or the failure message. */
    note: string;
    failed: boolean;
}

// Costs here are fractions of a cent, so the usual two decimal places would show every run as
// "$0.00". Four significant figures keeps a $0.0004 run and a $0.09 run both readable.
const formatCost = (costUsd: number | null): string => {
    if (costUsd === null) return "cost not reported";
    if (costUsd === 0) return "free";
    return "$" + costUsd.toPrecision(costUsd < 0.01 ? 2 : 4);
};

/**
 * "Describe the theme you want" — a sentence, a model, and a Generate button that fills the
 * theme's colors in from an LLM, reporting what each run charged. Developer-facing: it is only
 * rendered when the host says AI is available (in Bloom, when running from source).
 *
 * It applies colors through the same onApplyColor callback the color pickers use, so an AI
 * result is just an ordinary edit: previewed live, prunable, undoable with Reset, and saved by
 * the normal Save buttons.
 */
export const AiThemePrompt: React.FunctionComponent<{
    host: IGameThemeEditorHost;
    /** The theme's current resolved colors, given to the model as its starting point. */
    currentColors: Record<string, string>;
    /** Apply the whole set of colors the model chose, as one edit. */
    onApplyColors: (colors: Record<string, string>) => void;
}> = (props) => {
    const host = props.host;
    const [availability, setAvailability] = useState<AiAvailability | null>(
        null,
    );
    const [description, setDescription] = useState("");
    const [model, setModel] = useState(kDefaultAiModel);
    const [scope, setScope] = useState<AiScope>(kDefaultAiScope);
    const [keyEntry, setKeyEntry] = useState("");
    const [runs, setRuns] = useState<AiRun[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        // A host that does not implement this (or a Bloom whose server predates the endpoint)
        // simply gets no AI section, rather than an unhandled rejection in the console.
        host.getAiAvailability()
            .then(setAvailability)
            .catch(() =>
                setAvailability({
                    available: false,
                    hasKey: false,
                    providerName: "",
                }),
            );
    }, [host]);

    // Nothing to show until we know, and nothing at all when the host can't do AI requests.
    if (!availability || !availability.available) return null;

    const saveKey = async () => {
        setError("");
        try {
            await host.saveAiKey(keyEntry.trim());
            setKeyEntry("");
            setAvailability(await host.getAiAvailability());
        } catch (e) {
            setError((e as Error).message);
        }
    };

    const generate = async () => {
        if (!description.trim()) return;
        setBusy(true);
        setError("");
        const startedAt = Date.now();
        const modelLabel = aiModels.find((m) => m.id === model)?.label ?? model;
        try {
            const result = await host.requestAiCompletion(
                model,
                buildSystemPrompt(scope, props.currentColors),
                buildUserPrompt(description),
            );
            const seconds = (Date.now() - startedAt) / 1000;
            const parsed = parseAiThemeReply(
                result.text,
                variableNamesForScope(scope),
            );
            props.onApplyColors(parsed.variables);
            setRuns((prev) => [
                {
                    id: prev.length,
                    modelLabel,
                    costUsd: result.costUsd,
                    seconds,
                    note:
                        parsed.summary ||
                        `${Object.keys(parsed.variables).length} colors set`,
                    failed: false,
                },
                ...prev,
            ]);
        } catch (e) {
            const seconds = (Date.now() - startedAt) / 1000;
            const message = (e as Error).message;
            setError(message);
            // A failed run still shows up in the list: a model that charges and then returns
            // something unusable is exactly what this comparison is for.
            setRuns((prev) => [
                {
                    id: prev.length,
                    modelLabel,
                    costUsd: null,
                    seconds,
                    note: message,
                    failed: true,
                },
                ...prev,
            ]);
        } finally {
            setBusy(false);
        }
    };

    const total = runs.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);

    if (!availability.hasKey)
        return (
            <div css={blockStyle}>
                <div css={labelStyle}>
                    Fill in colors with AI — paste your{" "}
                    {availability.providerName} API key to enable it
                </div>
                <div css={rowStyle}>
                    <input
                        type="password"
                        value={keyEntry}
                        placeholder={`${availability.providerName} API key`}
                        onChange={(e) => setKeyEntry(e.target.value)}
                        css={[
                            inputStyle,
                            css`
                                flex: 1 1 260px;
                            `,
                        ]}
                    />
                    <button
                        type="button"
                        disabled={!keyEntry.trim()}
                        onClick={saveKey}
                        css={generateButtonStyle}
                    >
                        Save Key
                    </button>
                </div>
                {error && <div css={errorStyle}>{error}</div>}
            </div>
        );

    return (
        <div css={blockStyle}>
            <div css={labelStyle}>Fill in colors with AI</div>
            <div css={rowStyle}>
                <input
                    type="text"
                    value={description}
                    placeholder="a few words, e.g. “a stormy night at sea”"
                    disabled={busy}
                    onChange={(e) => setDescription(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") generate();
                    }}
                    css={[
                        inputStyle,
                        css`
                            flex: 1 1 220px;
                            min-width: 140px;
                        `,
                    ]}
                />
                <select
                    value={model}
                    disabled={busy}
                    onChange={(e) => setModel(e.target.value)}
                    title="Which model to ask"
                    css={selectStyle}
                >
                    {aiModels.map((m) => (
                        <option key={m.id} value={m.id}>
                            {m.label}
                        </option>
                    ))}
                </select>
                <select
                    value={scope}
                    disabled={busy}
                    onChange={(e) => setScope(e.target.value as AiScope)}
                    title="How many of the theme's colors the model may set"
                    css={selectStyle}
                >
                    {aiScopes.map((s) => (
                        <option key={s.value} value={s.value} title={s.title}>
                            {s.label}
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    disabled={busy || !description.trim()}
                    onClick={generate}
                    css={generateButtonStyle}
                >
                    {busy ? "Asking…" : "Generate"}
                </button>
            </div>

            {error && <div css={errorStyle}>{error}</div>}

            {runs.length > 0 && (
                <div css={runsStyle}>
                    {runs.map((run) => (
                        <div
                            key={run.id}
                            css={css`
                                display: flex;
                                gap: 6px;
                                align-items: baseline;
                                color: ${run.failed ? "#a33" : "#555"};
                            `}
                        >
                            <span
                                css={css`
                                    font-weight: 600;
                                    white-space: nowrap;
                                `}
                            >
                                {run.modelLabel}
                            </span>
                            <span
                                css={css`
                                    white-space: nowrap;
                                    font-variant-numeric: tabular-nums;
                                `}
                            >
                                {formatCost(run.costUsd)} ·{" "}
                                {run.seconds.toFixed(1)}s
                            </span>
                            <span
                                css={css`
                                    flex: 1;
                                    min-width: 0;
                                    overflow: hidden;
                                    text-overflow: ellipsis;
                                    white-space: nowrap;
                                `}
                                title={run.note}
                            >
                                {run.note}
                            </span>
                        </div>
                    ))}
                    {runs.length > 1 && (
                        <div
                            css={css`
                                border-top: 1px solid #e0e0e0;
                                padding-top: 3px;
                                font-weight: 600;
                                color: #444;
                            `}
                        >
                            {runs.length} runs this session ·{" "}
                            {formatCost(total)} total
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

const blockStyle = css`
    flex: 1 1 380px;
    min-width: 280px;
    display: flex;
    flex-direction: column;
    gap: 4px;
`;

const labelStyle = css`
    font-size: 12px;
    color: #555;
`;

const rowStyle = css`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
`;

const inputStyle = css`
    box-sizing: border-box;
    padding: 5px 7px;
    font-size: 14px;
    border: 1px solid #c0c0c0;
    border-radius: 4px;
    &:disabled {
        background: #f3f3f3;
        color: #777;
    }
`;

const selectStyle = css`
    padding: 5px 4px;
    font-size: 12px;
    border: 1px solid #c0c0c0;
    border-radius: 4px;
    background: white;
    max-width: 150px;
`;

const generateButtonStyle = css`
    padding: 6px 14px;
    font-size: 13px;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    border-radius: 4px;
    cursor: pointer;
    white-space: nowrap;
    border: 1px solid ${bloom.blue};
    background: ${bloom.blue};
    color: white;
    &:hover:not(:disabled) {
        background: ${bloom.blueText};
    }
    &:disabled {
        opacity: 0.5;
        cursor: default;
    }
`;

const errorStyle = css`
    font-size: 12px;
    color: #a33;
`;

// The per-run log. Capped in height so a long comparison session can't push the panes off
// the bottom of the dialog.
const runsStyle = css`
    font-size: 11px;
    line-height: 1.5;
    max-height: 72px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 1px;
`;
