// SPDX-License-Identifier: AGPL-3.0-only
// Native loader/startup diagnostic. Does not initialize a fabricated core,
// send a join or return fake check results. The UI helper acknowledges only
// the standard no-antivirus warning. Run with networking disabled.
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include <wchar.h>

static int window_count = 0;
static BOOL CALLBACK acknowledge_no_av(HWND window, LPARAM unused) {
    (void)unused;
    WCHAR title[128], text[1024];
    if (!IsWindowVisible(window) || !GetWindowTextW(window, title, 128) || wcscmp(title, L"MTA: San Andreas")) return TRUE;
    HWND child = FindWindowExW(window, NULL, L"Static", NULL);
    while (child) {
        if (GetWindowTextW(child, text, 1024) && wcsstr(text, L"Are you having problems running MTA:SA?") && wcsstr(text, L"online help")) {
            HWND no = GetDlgItem(window, IDNO);
            if (no && IsWindowEnabled(no)) {
                PostMessageW(window, WM_COMMAND, MAKEWPARAM(IDNO, BN_CLICKED), (LPARAM)no);
                puts("WEBSA_ONLINE_HELP_DECLINED");
            }
            break;
        }
        if (GetWindowTextW(child, text, 1024) && wcsstr(text, L"MTA could not detect an anti-virus on your PC.")) {
            HWND ok = GetDlgItem(window, IDOK);
            if (ok && IsWindowEnabled(ok)) {
                PostMessageW(window, WM_COMMAND, MAKEWPARAM(IDOK, BN_CLICKED), (LPARAM)ok);
                puts("WEBSA_NO_AV_WARNING_ACKNOWLEDGED");
            }
            break;
        }
        child = FindWindowExW(window, child, L"Static", NULL);
    }
    return TRUE;
}
static BOOL CALLBACK child_text(HWND window, LPARAM unused) {
    (void)unused;
    WCHAR kind[80], text[1024]; char utf8[4096];
    GetClassNameW(window, kind, 80);
    if (wcscmp(kind, L"Static") && wcscmp(kind, L"Button")) return TRUE;
    if (GetWindowTextW(window, text, 1024) > 0 && WideCharToMultiByte(CP_UTF8, 0, text, -1, utf8, sizeof(utf8), NULL, NULL)) printf("WEBSA_WINDOW_TEXT %s\n", utf8);
    return TRUE;
}
static BOOL CALLBACK window_text(HWND window, LPARAM unused) {
    (void)unused;
    WCHAR text[1024]; char utf8[4096];
    if (!IsWindowVisible(window) || GetWindowTextW(window, text, 1024) <= 0) return TRUE;
    if (++window_count > 64) return FALSE;
    if (WideCharToMultiByte(CP_UTF8, 0, text, -1, utf8, sizeof(utf8), NULL, NULL)) printf("WEBSA_WINDOW_TITLE %s\n", utf8);
    EnumChildWindows(window, child_text, 0);
    return TRUE;
}

int main(int argc, char **argv) {
    if (argc == 2 && (!strcmp(argv[1], "--acknowledge-no-antivirus") || !strcmp(argv[1], "--startup-dialogs"))) { EnumWindows(acknowledge_no_av, 0); return 0; }
    if (argc == 2 && !strcmp(argv[1], "--windows")) { EnumWindows(window_text, 0); return 0; }
    if (argc != 2) {
        fprintf(stderr, "Usage: module-probe.exe absolute-path-to-netc.dll | --windows | --acknowledge-no-antivirus\n");
        return 2;
    }
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    puts("{\"stage\":\"probe-process-started\",\"nativeAdmissionTested\":false}");
    fflush(stdout);
    HMODULE module = LoadLibraryExA(argv[1], NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
    if (!module) {
        printf("{\"moduleLoaded\":false,\"win32Error\":%lu,\"nativeAdmissionTested\":false}\n", (unsigned long)GetLastError());
        return 1;
    }
    const char *names[] = {"CheckCompatibility", "InitNetInterface", "ReleaseNetInterface"};
    int complete = 1;
    printf("{\"moduleLoaded\":true,\"exports\":{");
    for (unsigned i = 0; i < sizeof(names) / sizeof(names[0]); ++i) {
        const int found = GetProcAddress(module, names[i]) != NULL;
        if (!found) complete = 0;
        printf("%s\"%s\":%s", i ? "," : "", names[i], found ? "true" : "false");
    }
    printf("},\"initializedWithMtaCore\":false,\"nativeAdmissionTested\":false}\n");
    FreeLibrary(module);
    return complete ? 0 : 1;
}
