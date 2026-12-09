import { post, useWatchApiData } from "../../utils/bloomApi";

/**
 * What the image gallery needs to search Bloom's Pixabay gateway as the logged-in user: the
 * Bloom Library session token (undefined when nobody is logged in), and a way to start a login.
 * The token is asked for again whenever the login changes, so that a login made while the
 * chooser is open lets the gallery retry the search that the gateway refused.
 */
export function useBloomLibraryLogin(): {
    bloomSessionToken: string | undefined;
    logIn: () => void;
} {
    const token = useWatchApiData<string>(
        "account/sessionToken",
        "",
        "account",
        "loginStateChanged",
    );
    return {
        bloomSessionToken: token || undefined,
        logIn: () => post("account/login"),
    };
}
