/*
 * MapleTile - MapleStory 창 미리보기 벽
 * 게임 창은 그대로(뒤에 둔 채) 두고, 한 창 안에 번호 붙은 실시간 미리보기 격자로 보여 줌 (DWM 썸네일, CPU 거의 안 씀)
 * 화면 간격: 실시간 대신 몇 초마다 한 번만 찍어서 띄울 수 있음 (그래픽카드 없는 PC용, 게임 창은 안 건드림)
 * 칸 클릭(또는 숫자키) -> 그 게임이 앞으로. Ctrl+Alt+V -> 미리보기 창 다시 앞으로.
 * VCW: 옆에 vcw.txt가 있으면 X를 눌러도 숨어서 기다리고, VCW에서 누른 「켜기 · 끄기」만 받음 (다른 명령은 없음)
 * 실행하면: 미리보기 창 + CPU 설정(우선순위·코어 나누기·스로틀 끄기·메모리 정리·고성능 전원)
 * 옵션: wait(숨은 채로 시작), high, nocpu, notrim, nopower, uninstall, [칸수 줄수] (안 주면 크기에 맞게 자동)
 * 순서: PID 작은 창부터 (먼저 켠 창이 1번)
 */
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <windowsx.h>
#include <dwmapi.h>
#include <stdlib.h>
#include <wchar.h>
#include <stdio.h>
#include <psapi.h>
#include <powrprof.h>
#include <shellapi.h>
#include <winhttp.h>

#define MAXW 128
static const wchar_t *PREFIX = L"MapleStory";

typedef struct { HWND h; DWORD pid; } Item;
static Item items[MAXW];
static int count = 0;

static BOOL CALLBACK enum_cb(HWND h, LPARAM lp) {
    (void)lp;
    if (count >= MAXW || !IsWindowVisible(h)) return TRUE;
    if (GetWindow(h, GW_OWNER) != NULL) return TRUE;
    wchar_t t[512];
    if (GetWindowTextW(h, t, 512) <= 0) return TRUE;
    if (wcsncmp(t, PREFIX, wcslen(PREFIX)) != 0) return TRUE;
    DWORD pid = 0;
    GetWindowThreadProcessId(h, &pid);
    items[count].h = h; items[count].pid = pid; count++;
    return TRUE;
}
static int cmp(const void *a, const void *b) {
    const Item *x = a, *y = b;
    if (x->pid != y->pid) return x->pid < y->pid ? -1 : 1;
    return (UINT_PTR)x->h < (UINT_PTR)y->h ? -1 : 1;
}
static void collect(void) { count = 0; EnumWindows(enum_cb, 0); qsort(items, count, sizeof(Item), cmp); }

static void set_dpi_aware(void) {
    HMODULE u = GetModuleHandleW(L"user32.dll");
    typedef BOOL (WINAPI *Ctx)(HANDLE);
    Ctx f = u ? (Ctx)GetProcAddress(u, "SetProcessDpiAwarenessContext") : NULL;
    if (f && f((HANDLE)-4)) return;
    SetProcessDPIAware();
}

static int g_cols = 0, g_rows = 0, g_cpu = 1, g_high = 0, g_trim = 1, g_power = 1;

/* Win11이 뒤에 있는 창을 느리게 돌리는 것(EcoQoS 스로틀) 끄기 */
typedef struct { ULONG Version, ControlMask, StateMask; } PTS;
static int no_throttle(HANDLE h) {
    typedef BOOL (WINAPI *SPI)(HANDLE, int, LPVOID, DWORD);
    static SPI f = NULL; static int tried = 0;
    if (!tried) { tried = 1; f = (SPI)GetProcAddress(GetModuleHandleW(L"kernel32.dll"), "SetProcessInformation"); }
    if (!f) return 0;
    PTS st = { 1, 0x1 | 0x4, 0 };          /* 실행 속도 + 타이머 정밀도 스로틀 해제 */
    return f(h, 4 /* ProcessPowerThrottling */, &st, sizeof st) != 0;
}

/* 앞(활성) 창이 아닌 게임의 쓰지 않는 메모리를 정리 */
static int trim_all(void) {
    DWORD fgpid = 0; HWND fg = GetForegroundWindow();
    if (fg) GetWindowThreadProcessId(fg, &fgpid);
    int n = 0;
    for (int i = 0; i < count; i++) {
        if (items[i].pid == fgpid) continue;
        HANDLE h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION, FALSE, items[i].pid);
        if (h) { if (EmptyWorkingSet(h)) n++; CloseHandle(h); }
    }
    return n;
}

static const GUID HIGH_PERF = {0x8c5e7fda,0xe8bf,0x4a96,{0x9a,0x85,0xa6,0xe2,0x3a,0x8c,0x63,0x5c}}; /* 고성능 */
static const wchar_t *g_powermsg = L"안 바꿈";
static void set_power(void) {
    if (!g_power) return;
    g_powermsg = PowerSetActiveScheme(NULL, &HIGH_PERF) == ERROR_SUCCESS ? L"고성능" : L"바꾸기 실패";
}

/* 우선순위 올리고 코어 나누기 + 결과를 MapleTile.txt에 */
static void apply_cpu(void) {
    if (!g_cpu || count == 0) return;
    DWORD_PTR pm = 0, sm = 0;
    GetProcessAffinityMask(GetCurrentProcess(), &pm, &sm);
    int core[64], N = 0;
    for (int b = 0; b < (int)(sizeof(DWORD_PTR) * 8) && N < 64; b++)
        if (sm & ((DWORD_PTR)1 << b)) core[N++] = b;
    if (N == 0) return;
    int first = 0, use = N;
    if (N > count) { first = 1; use = N - 1; }      /* 0번 코어는 Windows용으로 비움 */

    wchar_t path[MAX_PATH];
    GetModuleFileNameW(NULL, path, MAX_PATH);
    wchar_t *dot = wcsrchr(path, L'.'); if (dot) wcscpy(dot, L".txt");
    FILE *fp = _wfopen(path, L"w, ccs=UTF-8");
    SYSTEMTIME st; GetLocalTime(&st);
    if (fp) fwprintf(fp, L"MapleTile %04d-%02d-%02d %02d:%02d:%02d  창 %d개, 코어 %d개, 우선순위 %ls, 전원 %ls, 메모리 정리 %ls\n\n",
                     st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond,
                     count, N, g_high ? L"높음" : L"보통 초과", g_powermsg, g_trim ? L"10분마다" : L"끔");

    for (int i = 0; i < count; i++) {
        DWORD_PTR mask = 0;
        int a, b;
        if (use >= count) { a = first + use * i / count; b = first + use * (i + 1) / count; }
        else { a = first + i % use; b = a + 1; }      /* 코어보다 창이 많으면 돌아가며 나눔 */
        for (int k = a; k < b; k++) mask |= (DWORD_PTR)1 << core[k];

        int okp = 0, oka = 0;
        HANDLE h = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, items[i].pid);
        if (h) {
            okp = SetPriorityClass(h, g_high ? HIGH_PRIORITY_CLASS : ABOVE_NORMAL_PRIORITY_CLASS) != 0;
            oka = SetProcessAffinityMask(h, mask) != 0;
            no_throttle(h);
            CloseHandle(h);
        }
        if (fp) {
            wchar_t cs[300] = L""; int len = 0;
            for (int k = a; k < b && len < 280; k++)
                len += swprintf(cs + len, 300 - len, k == a ? L"%d" : L",%d", core[k]);
            wchar_t t[160] = L""; GetWindowTextW(items[i].h, t, 160);
            fwprintf(fp, L"%2d번 칸  PID %-6lu  코어 %-12ls %ls  %ls\n", i + 1, (unsigned long)items[i].pid, cs,
                     (okp && oka) ? L"OK" : L"실패(관리자 권한으로 실행)", t);
        }
    }
    if (fp) fclose(fp);
}

static const wchar_t *RUNKEY = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";

/* 고른 화면 간격 기억하기 (초, 0 = 실시간) */
static const wchar_t *CFGKEY = L"Software\\MapleTile";
static const int EVERY[] = { 0, 1, 3, 5, 10, 30 };
#define NEVERY ((int)(sizeof EVERY / sizeof EVERY[0]))
static int g_every = 5;
static void load_every(void) {
    DWORD v = 0, n = sizeof v;
    if (RegGetValueW(HKEY_CURRENT_USER, CFGKEY, L"Every", RRF_RT_REG_DWORD, NULL, &v, &n) != ERROR_SUCCESS) return;
    for (int i = 0; i < NEVERY; i++) if ((int)v == EVERY[i]) g_every = (int)v;
}
static void save_every(void) {
    DWORD v = (DWORD)g_every;
    RegSetKeyValueW(HKEY_CURRENT_USER, CFGKEY, L"Every", REG_DWORD, &v, sizeof v);
}

/* ---- VCW에서 켜기 · 끄기 ----
 * exe 옆의 vcw.txt(서버 주소 · 열쇠)를 읽고, 5초마다 "PC 3, 지금 보임/숨음"을 알리면서 누른 버튼이 있는지 물어봄.
 * 답은 ok / nopc / show 번호 / hide 번호 네 가지만 알아들음 */
static wchar_t g_server[256], g_key[80];
static volatile LONG g_pc = 0, g_hidden = 0, g_net = 0, g_games = 0;
enum { N_WAIT, N_OK, N_OFF, N_NOPC, N_KEY };
static HANDLE g_wake;
static int waiting(void) { return g_server[0] && g_pc > 0; }
static void load_vcw(void) {
    wchar_t path[MAX_PATH]; GetModuleFileNameW(NULL, path, MAX_PATH);
    wchar_t *sl = wcsrchr(path, L'\\'); if (!sl || sl - path > MAX_PATH - 12) return;
    wcscpy(sl + 1, L"vcw.txt");
    FILE *fp = _wfopen(path, L"r, ccs=UTF-8"); if (!fp) return;
    wchar_t ln[400];
    while (fgetws(ln, 400, fp)) {
        ln[wcscspn(ln, L"\r\n \t")] = 0;
        if (wcsncmp(ln, L"server=", 7) == 0 && wcslen(ln + 7) < 256) wcscpy(g_server, ln + 7);
        else if (wcsncmp(ln, L"key=", 4) == 0 && wcslen(ln + 4) < 80) wcscpy(g_key, ln + 4);
    }
    fclose(fp);
    if (wcsncmp(g_server, L"https://", 8) != 0 && wcsncmp(g_server, L"http://localhost:", 17) != 0) g_server[0] = 0;
    DWORD v = 0, n = sizeof v;
    if (RegGetValueW(HKEY_CURRENT_USER, CFGKEY, L"Pc", RRF_RT_REG_DWORD, NULL, &v, &n) == ERROR_SUCCESS && v <= 9999) g_pc = (LONG)v;
}
static void save_pc(int pc) {
    DWORD v = (DWORD)pc; g_pc = pc; g_net = N_WAIT;
    RegSetKeyValueW(HKEY_CURRENT_USER, CFGKEY, L"Pc", REG_DWORD, &v, sizeof v);
    SetEvent(g_wake);
}
/* 한 번 물어보기. HTTP 상태 번호, 연결이 안 되면 0 */
static int vcw_ask(HINTERNET ses, const char *body, char *out, int n) {
    URL_COMPONENTS u = { sizeof u }; wchar_t host[256]; int st = 0; out[0] = 0;
    u.lpszHostName = host; u.dwHostNameLength = 256;
    if (!WinHttpCrackUrl(g_server, 0, 0, &u)) return 0;
    HINTERNET c = WinHttpConnect(ses, host, u.nPort, 0); if (!c) return 0;
    HINTERNET r = WinHttpOpenRequest(c, L"POST", L"/api/tile", NULL, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
                                     u.nScheme == INTERNET_SCHEME_HTTPS ? WINHTTP_FLAG_SECURE : 0);
    if (r) {
        wchar_t hd[200]; DWORD len = (DWORD)strlen(body), code = 0, cn = sizeof code, got = 0, all = 0;
        swprintf(hd, 200, L"Authorization: Bearer %ls\r\nContent-Type: application/x-www-form-urlencoded\r\n", g_key);
        if (WinHttpSendRequest(r, hd, (DWORD)-1, (LPVOID)body, len, len, 0) && WinHttpReceiveResponse(r, NULL)
            && WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, NULL, &code, &cn, NULL)) {
            st = (int)code;
            while (all < (DWORD)n - 1 && WinHttpReadData(r, out + all, (DWORD)n - 1 - all, &got) && got) all += got;
            out[all] = 0;
        }
        WinHttpCloseHandle(r);
    }
    WinHttpCloseHandle(c);
    return st;
}
#define WM_APP_SHOW (WM_APP + 1)
#define WM_APP_QUIT (WM_APP + 2)
#define WM_APP_VCW  (WM_APP + 3)     /* wp: 0 숨기기, 1 보이기, 2 상태만 바뀜 */
#define WM_APP_TRAY (WM_APP + 4)
static DWORD WINAPI vcw_loop(LPVOID p) {
    HWND h = p; unsigned long long seen = 0, id;
    HINTERNET ses = WinHttpOpen(L"MapleTile/2", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!ses) return 0;
    WinHttpSetTimeouts(ses, 10000, 10000, 10000, 10000);
    unsigned me = (unsigned)(GetTickCount64() ^ ((ULONGLONG)GetCurrentProcessId() << 12));
    for (;;) {
        DWORD rest = 5000;
        if (waiting()) {
            char b[160], a[64]; LONG pc = g_pc;
            snprintf(b, sizeof b, "pc=%ld&id=%u&shown=%d&games=%ld&v=2&done=%llu", (long)pc, me, g_hidden ? 0 : 1, (long)g_games, seen);
            int st = vcw_ask(ses, b, a, sizeof a), was = g_net, on = -1;
            int now = st == 200 ? N_OK : st == 401 ? N_KEY : N_OFF;
            if (st == 200 && strcmp(a, "nopc") == 0) now = N_NOPC;
            else if (st == 200 && sscanf(a, "show %llu", &id) == 1) on = 1;
            else if (st == 200 && sscanf(a, "hide %llu", &id) == 1) on = 0;
            if (pc == g_pc) { g_net = now; if (now != was) PostMessageW(h, WM_APP_VCW, 2, 0); }
            if (on >= 0) { if (id != seen) { seen = id; PostMessageW(h, WM_APP_VCW, (WPARAM)on, 0); } rest = 600; }   /* 곧 "했어요"라고 알림 */
        }
        WaitForSingleObject(g_wake, rest);
    }
}

/* 윈도우 켤 때 자동으로 켜지지 않음. 전 버전이 시작프로그램에 등록해 둔 것도 지움 */
static void del_autostart(void) {
    HKEY k;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, RUNKEY, 0, KEY_SET_VALUE, &k) == ERROR_SUCCESS) {
        RegDeleteValueW(k, L"MapleTile");
        RegCloseKey(k);
    }
}


/* ---------------- 미리보기 벽 ---------------- */
typedef struct { HWND h; DWORD pid; HTHUMBNAIL th; RECT tile, img; int minimized; int snap; wchar_t name[96]; } Game;   /* snap: 찍어 둔 화면이 있음 */
static Game G[MAXW]; static int NG = 0;
static HWND gv;
static int o_fill = 1, o_zoom = 0 /* 크게 보기: 처음에는 꺼 둠. 버튼이나 Z로 켬 */, o_top = 0, o_alert = 0, o_full = 0;
static int zoomIdx = -1, hoverIdx = -1; static ULONGLONG hoverSince = 0;
static WINDOWPLACEMENT g_wp = { sizeof(WINDOWPLACEMENT) };
static HFONT fBar, fName, fNum;
static double S = 1.0;   /* DPI 배율 */
#define PX(v) ((int)((v) * S + 0.5))

enum { B_FILL, B_ZOOM, B_TOP, B_ALERT, B_EVERY, B_VCW, B_FULL, B_HELP, NB };

#define T_HOVER 1
#define T_SCAN 2
#define T_TRIM 3
#define T_SNAP 4      /* 정한 간격마다 찍기 */
#define T_SOON 5      /* 창 크기 · 게임 수가 바뀌면 곧 한 번 */
static RECT btn[NB];

static const wchar_t *HELP =
    L"MapleTile 미리보기 사용법\n\n"
    L"칸 클릭 / 숫자키 1~9, 0(10번)  그 게임을 앞으로\n"
    L"Ctrl+Alt+V  (어디서든) 미리보기 창 다시 앞으로\n\n"
    L"F    꽉 채우기 켜기/끄기 (끄면 비율 유지)\n"
    L"Z    크게 보기 켜기/끄기 (처음에는 꺼짐): 마우스를 칸에 0.4초 올리면 2배\n"
    L"T    미리보기 창 맨 앞 고정\n"
    L"A    알림: 게임 창이 꺼지면 삑 3번\n"
    L"S    화면 간격: 실시간 / 1 / 3 / 5 / 10 / 30초마다 한 번\n"
    L"     (그래픽카드 없는 PC는 길게 할수록 가벼워요)\n"
    L"VCW 버튼: 이 컴퓨터의 PC 번호. 정해 두면 X를 눌러도 숨어서\n"
    L"     기다리고, VCW의 「켜기」로 다시 나타나요.\n"
    L"     완전히 끄기: 시계 옆 아이콘을 오른쪽 클릭\n"
    L"F11  전체화면 (Esc로 나가기)\n"
    L"R    지금 다시 찾기\n"
    L"F1   이 도움말\n\n"
    L"게임 창은 옮기거나 크기를 바꾸지 않아요. 최소화된 창은 미리보기가 안 나와서\n"
    L"최소화를 풀고 이 창 뒤로 보내요.";

static void make_name(HWND h, wchar_t *out, int n) {
    wchar_t t[512]; GetWindowTextW(h, t, 512);
    wchar_t *p = wcsstr(t, L" | ");
    if (p) {
        p += 3;
        wchar_t *e = p; while (*e && *e != L'@' && *e != L'|') e++;
        while (e > p && e[-1] == L' ') e--;
        *e = 0;
        if (*p) { swprintf(out, n, L"%ls", p); return; }
    }
    DWORD pid = 0; GetWindowThreadProcessId(h, &pid);
    swprintf(out, n, L"PID %lu", (unsigned long)pid);
}

static void thumb_set(int i, RECT r, int visible) {
    if (!G[i].th) return;
    DWM_THUMBNAIL_PROPERTIES p = {0};
    p.dwFlags = DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_SOURCECLIENTAREAONLY | DWM_TNP_OPACITY;
    p.rcDestination = r; p.fVisible = visible; p.fSourceClientAreaOnly = TRUE; p.opacity = 255;
    DwmUpdateThumbnailProperties(G[i].th, &p);
}

static void src_size(int i, int *w, int *h) {
    RECT c; *w = 4; *h = 3;
    if (GetClientRect(G[i].h, &c) && c.right > 0 && c.bottom > 0) { *w = c.right; *h = c.bottom; }
}

/* 실시간일 때만 DWM 미리보기를 계속 보여 줌. 간격을 정했으면 찍을 때만 잠깐 보임 */
static int snapFail = 0;   /* 이 PC에서 찍기가 안 됨 -> 빈칸 대신 실시간으로 */
static int live(int i) { return (!g_every || snapFail) && !G[i].minimized; }
static void snap_soon(void) { if (g_every) SetTimer(gv, T_SOON, 150, NULL); }

static int topbar(void) { return o_full ? 0 : PX(34); }

static void layout(void) {
    RECT cr; GetClientRect(gv, &cr);
    int top = topbar(), W = cr.right, H = cr.bottom - top, hdr = PX(26), gap = PX(2);
    if (NG == 0 || W <= 0 || H <= 0) return;
    int bestC = 1; double best = -1;
    if (g_cols > 0) bestC = g_cols;
    else for (int c = 1; c <= NG; c++) {
        int r = (NG + c - 1) / c;
        double tw = (double)W / c - gap, th = (double)H / r - gap - hdr;
        if (tw <= 0 || th <= 0) continue;
        double sc = tw / 4.0 < th / 3.0 ? tw / 4.0 : th / 3.0;
        if (sc > best) { best = sc; bestC = c; }
    }
    int cols = bestC, rows = (NG + cols - 1) / cols;
    if (g_rows > rows) rows = g_rows;
    for (int i = 0; i < NG; i++) {
        int c = i % cols, r = i / cols;
        RECT t = { W * c / cols, top + H * r / rows, W * (c + 1) / cols - gap, top + H * (r + 1) / rows - gap };
        G[i].tile = t;
        RECT img = { t.left, t.top + hdr, t.right, t.bottom };
        if (!o_fill) {
            int sw, sh; src_size(i, &sw, &sh);
            int aw = img.right - img.left, ah = img.bottom - img.top;
            int w = aw, h = (int)((double)aw * sh / sw);
            if (h > ah) { h = ah; w = (int)((double)ah * sw / sh); }
            img.left += (aw - w) / 2; img.top += (ah - h) / 2; img.right = img.left + w; img.bottom = img.top + h;
        }
        G[i].img = img;
        G[i].snap = 0;
        if (i != zoomIdx) thumb_set(i, img, live(i));
    }
    snap_soon();
}

static RECT zoom_rect(int i) {
    RECT cr; GetClientRect(gv, &cr);
    RECT a = G[i].img; int top = topbar();
    int w = (a.right - a.left) * 2, h = (a.bottom - a.top) * 2;
    if (w > cr.right) w = cr.right;
    if (h > cr.bottom - top) h = cr.bottom - top;
    int x = (a.left + a.right) / 2 - w / 2, y = (a.top + a.bottom) / 2 - h / 2;
    if (x < 0) x = 0; if (y < top) y = top;
    if (x + w > cr.right) x = cr.right - w; if (y + h > cr.bottom) y = cr.bottom - h;
    RECT z = { x, y, x + w, y + h }; return z;
}
static void unzoom(void) {
    if (zoomIdx >= 0 && zoomIdx < NG) thumb_set(zoomIdx, G[zoomIdx].img, live(zoomIdx));
    zoomIdx = -1;
}
static void zoom(int i) {
    unzoom();
    if (i < 0 || G[i].minimized) return;
    /* 다시 등록해야 다른 칸 위에 그려짐 */
    DwmUnregisterThumbnail(G[i].th); G[i].th = NULL;
    if (DwmRegisterThumbnail(gv, G[i].h, &G[i].th) != S_OK) G[i].th = NULL;
    zoomIdx = i;
    thumb_set(i, zoom_rect(i), TRUE);
}

static int hit(POINT p) {
    if (zoomIdx >= 0) { RECT z = zoom_rect(zoomIdx); if (PtInRect(&z, p)) return zoomIdx; }
    for (int i = 0; i < NG; i++) if (PtInRect(&G[i].tile, p)) return i;
    return -1;
}

/* ---- 몇 초마다 한 번 찍기 ----
 * DWM 미리보기를 잠깐 켜고 -> 이 창이 화면에 그려진 것을 그대로 찍고 -> 다시 끔. 찍은 사진은 다음 번까지 그대로 보여 줌.
 * 게임 창에는 아무 요청도 안 보냄. 다른 창에 가려진 칸은 그 창이 찍히니까 건너뜀 */
static HDC snapDC; static HBITMAP snapBM; static HGDIOBJ snapOld; static int snapW, snapH;
static SYSTEMTIME snapAt; static int snapFlush = 2;
static int uncovered(int i) {
    RECT r = G[i].img; int dx = (r.right - r.left) / 8, dy = (r.bottom - r.top) / 8;
    if (dx < 1 || dy < 1) return 0;
    POINT p[5] = { { (r.left + r.right) / 2, (r.top + r.bottom) / 2 }, { r.left + dx, r.top + dy }, { r.right - dx, r.top + dy },
                   { r.left + dx, r.bottom - dy }, { r.right - dx, r.bottom - dy } };
    for (int k = 0; k < 5; k++) { ClientToScreen(gv, &p[k]); if (WindowFromPoint(p[k]) != gv) return 0; }
    return 1;
}
#define WAITC RGB(9, 10, 12)     /* 아직 못 찍은 칸의 바탕색. 찍은 사진이 거의 이 색이면 미리보기가 아직 안 그려진 것 */
static int not_drawn(RECT r) {
    int n = 0;
    for (int y = 1; y < 8; y++) for (int x = 1; x < 8; x++)
        if (GetPixel(snapDC, r.left + (r.right - r.left) * x / 8, r.top + (r.bottom - r.top) * y / 8) == WAITC) n++;
    return n >= 40;
}
static void snap(void) {
    RECT cr; GetClientRect(gv, &cr);
    if (!g_every || snapFail || NG == 0 || zoomIdx >= 0 || IsIconic(gv) || !IsWindowVisible(gv) || cr.right <= 0 || cr.bottom <= 0) return;
    int ok[MAXW] = {0}, any = 0, retry = 0;
    for (int i = 0; i < NG; i++) if (G[i].th && !G[i].minimized && uncovered(i)) { ok[i] = any = 1; }
    if (!any) return;
    HDC sc = GetDC(NULL); if (!sc) return;
    if (!snapDC) snapDC = CreateCompatibleDC(sc);
    if (snapW != cr.right || snapH != cr.bottom) {
        HBITMAP b = CreateCompatibleBitmap(sc, cr.right, cr.bottom);
        if (!b) { ReleaseDC(NULL, sc); return; }
        HGDIOBJ was = SelectObject(snapDC, b);
        if (snapBM) DeleteObject(snapBM); else snapOld = was;
        snapBM = b; snapW = cr.right; snapH = cr.bottom;
        for (int i = 0; i < NG; i++) G[i].snap = 0;
    }
    for (int i = 0; i < NG; i++) if (ok[i]) thumb_set(i, G[i].img, TRUE);
    for (int k = 0; k < snapFlush; k++) if (DwmFlush() != S_OK) Sleep(50);      /* 화면에 그려질 때까지 */
    POINT o = { 0, 0 }; ClientToScreen(gv, &o);
    for (int i = 0; i < NG; i++) {
        RECT r = G[i].img;
        if (!ok[i] || !uncovered(i)) continue;
        if (!BitBlt(snapDC, r.left, r.top, r.right - r.left, r.bottom - r.top, sc, o.x + r.left, o.y + r.top, SRCCOPY)) continue;
        if (!G[i].snap && not_drawn(r)) { retry = 1; continue; }
        G[i].snap = 1;
    }
    ReleaseDC(NULL, sc);
    if (retry && snapFlush < 128) { snapFlush *= 2; SetTimer(gv, T_SOON, 300, NULL); }   /* 느린 PC: 더 기다려서 다시 */
    else if (retry) { snapFail = 1; snapFlush = 2; layout(); InvalidateRect(gv, NULL, FALSE); return; }
    GetLocalTime(&snapAt);
    InvalidateRect(gv, NULL, FALSE); UpdateWindow(gv);                          /* 사진을 먼저 그리고 나서 끔 (안 깜빡이게) */
    for (int i = 0; i < NG; i++) if (ok[i]) thumb_set(i, G[i].img, FALSE);
}
static void set_every(int sec) {
    g_every = sec; snapFail = 0; snapFlush = 2; KillTimer(gv, T_SOON); KillTimer(gv, T_SNAP);
    if (g_every) SetTimer(gv, T_SNAP, (UINT)g_every * 1000, NULL);
    unzoom(); layout(); InvalidateRect(gv, NULL, FALSE);
}

static void set_top(void) {
    SetWindowPos(gv, o_top ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

static void bring_game(int i) {
    if (i < 0 || i >= NG) return;
    HWND h = G[i].h;
    if (o_top) SetWindowPos(gv, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
    SetForegroundWindow(h);
    BringWindowToTop(h);
}

static int sync_games(void);
static void timers(int on) {
    static const UINT T[][2] = { { T_HOVER, 100 }, { T_SCAN, 1000 }, { T_TRIM, 10 * 60 * 1000 } };
    for (int i = 0; i < 3; i++) { if (on) SetTimer(gv, T[i][0], T[i][1], NULL); else KillTimer(gv, T[i][0]); }
    if (on && g_every) SetTimer(gv, T_SNAP, (UINT)g_every * 1000, NULL); else KillTimer(gv, T_SNAP);
    if (!on) KillTimer(gv, T_SOON);
}
static void show_viewer(void) {
    static int first = 1;
    int was = g_hidden; g_hidden = 0;
    if (was || first) timers(1);
    if (IsIconic(gv)) ShowWindow(gv, SW_RESTORE);
    ShowWindow(gv, first ? SW_SHOWMAXIMIZED : SW_SHOW); first = 0;
    /* 버튼으로 켤 때는 윈도우가 앞으로 못 오게 막을 수 있어서, 맨 위로 한 번 올렸다가 되돌림 */
    SetWindowPos(gv, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    SetForegroundWindow(gv);
    set_top();
    if (was) { sync_games(); SetEvent(g_wake); }
}
/* 숨기: 미리보기를 다 내려놓고 아무것도 안 그림. 게임 창은 그대로 둠 */
static void hide_viewer(void) {
    if (g_hidden) return;
    g_hidden = 1; timers(0);
    for (int i = 0; i < NG; i++) if (G[i].th) DwmUnregisterThumbnail(G[i].th);
    NG = 0; g_games = 0; zoomIdx = hoverIdx = -1;
    ShowWindow(gv, SW_HIDE);
    if (snapBM) { SelectObject(snapDC, snapOld); DeleteObject(snapBM); snapBM = NULL; snapW = snapH = 0; }
    SetEvent(g_wake);
}

/* 시계 옆 아이콘: VCW를 쓸 때만 */
static int trayOn = 0;
static void tray(int op, const wchar_t *say) {
    NOTIFYICONDATAW n = { sizeof n };
    n.hWnd = gv; n.uID = 1; n.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP; n.uCallbackMessage = WM_APP_TRAY;
    n.hIcon = LoadIconW(GetModuleHandleW(NULL), MAKEINTRESOURCEW(1)); if (!n.hIcon) n.hIcon = LoadIconW(NULL, IDI_APPLICATION);
    swprintf(n.szTip, 128, L"MapleTile · PC %ld%ls", (long)g_pc, g_hidden ? L" · 숨어서 기다리는 중" : L"");
    if (say) { n.uFlags |= NIF_INFO; n.dwInfoFlags = NIIF_INFO; wcscpy(n.szInfoTitle, L"MapleTile"); wcsncpy(n.szInfo, say, 255); }
    if (op == NIM_DELETE) { if (trayOn) Shell_NotifyIconW(NIM_DELETE, &n); trayOn = 0; return; }
    if (trayOn && Shell_NotifyIconW(NIM_MODIFY, &n)) return;
    trayOn = Shell_NotifyIconW(NIM_ADD, &n) ? 1 : 0;
}

/* PC 번호 묻기. 게임 창 제목에 「3-012」 같은 이름이 있으면 그 번호를 미리 넣어 둠 */
static HWND askW, askE; static int askR;
static LRESULT CALLBACK ask_proc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
    if (m == WM_COMMAND && (LOWORD(wp) == IDOK || LOWORD(wp) == IDCANCEL)) {
        wchar_t t[16]; GetWindowTextW(askE, t, 16); int v = _wtoi(t);
        if (LOWORD(wp) == IDOK && (v < 1 || v > 9999)) { MessageBeep(MB_ICONWARNING); SetFocus(askE); return 0; }
        askR = LOWORD(wp) == IDOK ? v : -1; return 0;
    }
    if (m == WM_CLOSE) { askR = -1; return 0; }
    return DefWindowProcW(h, m, wp, lp);
}
static int guess_pc(void) {
    for (int i = 0; i < count; i++) {
        wchar_t t[512]; if (GetWindowTextW(items[i].h, t, 512) <= 0) continue;
        for (wchar_t *p = wcschr(t, L'-'); p; p = wcschr(p + 1, L'-')) {
            wchar_t *a = p; while (a > t && iswdigit(a[-1])) a--;
            if (a < p && p - a <= 3 && iswdigit(p[1]) && iswdigit(p[2]) && iswdigit(p[3]) && !iswdigit(p[4])) return _wtoi(a);
        }
    }
    return 0;
}
static void ask_pc(void) {
    if (askW || !g_server[0]) return;
    HINSTANCE hi = GetModuleHandleW(NULL); static int reg = 0;
    if (!reg) { WNDCLASSW wc = {0}; wc.lpfnWndProc = ask_proc; wc.hInstance = hi; wc.lpszClassName = L"MapleTileAsk"; wc.hCursor = LoadCursor(NULL, IDC_ARROW); wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1); RegisterClassW(&wc); reg = 1; }
    RECT r = { 0, 0, PX(360), PX(150) }; AdjustWindowRect(&r, WS_POPUP | WS_CAPTION | WS_SYSMENU, FALSE);
    int w = r.right - r.left, hh = r.bottom - r.top;
    askW = CreateWindowExW(WS_EX_DLGMODALFRAME | WS_EX_TOPMOST, L"MapleTileAsk", L"MapleTile", WS_POPUP | WS_CAPTION | WS_SYSMENU,
                           (GetSystemMetrics(SM_CXSCREEN) - w) / 2, (GetSystemMetrics(SM_CYSCREEN) - hh) / 2, w, hh, g_hidden ? NULL : gv, NULL, hi, NULL);
    if (!askW) return;
    HWND s = CreateWindowExW(0, L"STATIC", L"이 컴퓨터는 VCW에서 몇 번 PC예요?\n정해 두면 VCW에서 미리보기를 켜고 끌 수 있어요.", WS_CHILD | WS_VISIBLE, PX(18), PX(16), PX(330), PX(44), askW, NULL, hi, NULL);
    askE = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | ES_NUMBER, PX(18), PX(70), PX(80), PX(26), askW, NULL, hi, NULL);
    HWND ok = CreateWindowExW(0, L"BUTTON", L"확인", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_DEFPUSHBUTTON, PX(160), PX(108), PX(85), PX(28), askW, (HMENU)IDOK, hi, NULL);
    HWND no = CreateWindowExW(0, L"BUTTON", L"나중에", WS_CHILD | WS_VISIBLE | WS_TABSTOP, PX(255), PX(108), PX(85), PX(28), askW, (HMENU)IDCANCEL, hi, NULL);
    HWND all[] = { s, askE, ok, no }; for (int i = 0; i < 4; i++) SendMessageW(all[i], WM_SETFONT, (WPARAM)fBar, TRUE);
    SendMessageW(askE, EM_LIMITTEXT, 4, 0);
    int v = g_pc > 0 ? g_pc : guess_pc(); wchar_t t[16];
    if (v > 0) { swprintf(t, 16, L"%d", v); SetWindowTextW(askE, t); }
    askR = 0; EnableWindow(gv, FALSE); ShowWindow(askW, SW_SHOW); SetForegroundWindow(askW); SetFocus(askE); SendMessageW(askE, EM_SETSEL, 0, -1);
    MSG m;
    while (!askR && GetMessageW(&m, NULL, 0, 0) > 0) if (!IsDialogMessageW(askW, &m)) { TranslateMessage(&m); DispatchMessageW(&m); }
    EnableWindow(gv, TRUE); DestroyWindow(askW); askW = NULL;
    if (!g_hidden) SetForegroundWindow(gv);
    if (askR > 0) { save_pc(askR); tray(NIM_MODIFY, NULL); }
    InvalidateRect(gv, NULL, FALSE);
}

static void toggle_full(void) {
    if (!o_full) {
        GetWindowPlacement(gv, &g_wp);
        MONITORINFO mi = { sizeof mi };
        GetMonitorInfoW(MonitorFromWindow(gv, MONITOR_DEFAULTTONEAREST), &mi);
        SetWindowLongPtrW(gv, GWL_STYLE, WS_POPUP | WS_VISIBLE);
        SetWindowPos(gv, NULL, mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right - mi.rcMonitor.left,
                     mi.rcMonitor.bottom - mi.rcMonitor.top, SWP_NOZORDER | SWP_FRAMECHANGED);
        o_full = 1;
    } else {
        SetWindowLongPtrW(gv, GWL_STYLE, WS_OVERLAPPEDWINDOW | WS_VISIBLE);
        SetWindowPlacement(gv, &g_wp);
        SetWindowPos(gv, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        o_full = 0;
    }
    unzoom(); layout(); InvalidateRect(gv, NULL, FALSE);
}

static void beep_n(int n) { for (int i = 0; i < n; i++) { Beep(1200, 180); Sleep(120); } }

/* 게임 창 목록 맞추기. 바뀌면 1 */
static int sync_games(void) {
    collect();
    int changed = (count != NG);
    for (int i = 0; i < count && !changed; i++) if (items[i].h != G[i].h) changed = 1;
    /* 최소화된 창은 미리보기가 안 나옴 → 최소화 풀고 미리보기 창 뒤로 */
    for (int i = 0; i < count && !IsIconic(gv); i++) {
        if (IsIconic(items[i].h)) {
            ShowWindow(items[i].h, SW_SHOWNOACTIVATE);
            SetWindowPos(items[i].h, gv, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }
    int mchanged = 0;
    if (!changed) {
        for (int i = 0; i < NG; i++) {
            int m = IsIconic(G[i].h) ? 1 : 0;
            if (m != G[i].minimized) { G[i].minimized = m; mchanged = 1; }
        }
        if (mchanged) { layout(); InvalidateRect(gv, NULL, FALSE); }
        return 0;
    }
    int before = NG;
    Game NGs[MAXW]; int n = 0;
    for (int i = 0; i < count; i++) {
        Game g = {0}; g.h = items[i].h; g.pid = items[i].pid;
        for (int j = 0; j < NG; j++) if (G[j].h == g.h) { g.th = G[j].th; G[j].th = NULL; break; }
        if (!g.th && DwmRegisterThumbnail(gv, g.h, &g.th) != S_OK) g.th = NULL;
        make_name(g.h, g.name, 96);
        g.minimized = IsIconic(g.h) ? 1 : 0;
        NGs[n++] = g;
    }
    for (int j = 0; j < NG; j++) if (G[j].th) DwmUnregisterThumbnail(G[j].th);
    memcpy(G, NGs, sizeof(Game) * n); NG = n;
    zoomIdx = -1; hoverIdx = -1; g_games = NG;
    layout();
    wchar_t t[64]; swprintf(t, 64, L"MapleTile - 메이플 창 %d개", NG); SetWindowTextW(gv, t);
    InvalidateRect(gv, NULL, FALSE);
    apply_cpu();
    if (o_alert && NG < before) { FlashWindow(gv, TRUE); beep_n(3); }
    return 1;
}

static void make_fonts(void) {
    if (fBar) DeleteObject(fBar); if (fName) DeleteObject(fName); if (fNum) DeleteObject(fNum);
    fBar  = CreateFontW(-PX(13), 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Malgun Gothic");
    fName = CreateFontW(-PX(15), 0, 0, 0, FW_BOLD, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Malgun Gothic");
    fNum  = CreateFontW(-PX(15), 0, 0, 0, FW_HEAVY, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
}

static void fill(HDC dc, RECT r, COLORREF c) { HBRUSH b = CreateSolidBrush(c); FillRect(dc, &r, b); DeleteObject(b); }

#define YEL RGB(242, 183, 5)
static void paint(HDC dc, RECT cr) {
    fill(dc, cr, RGB(14, 16, 20));
    SetBkMode(dc, TRANSPARENT);
    if (!o_full) {
        RECT bar = { 0, 0, cr.right, topbar() };
        fill(dc, bar, RGB(30, 33, 40));
        SelectObject(dc, fBar);
        SetTextColor(dc, RGB(230, 232, 236));
        wchar_t t[96]; int some = 0;
        for (int i = 0; i < NG; i++) if (G[i].snap) some = 1;
        if (g_every && some) swprintf(t, 96, L"메이플 창 %d개 · %02d:%02d:%02d 화면", NG, snapAt.wHour, snapAt.wMinute, snapAt.wSecond);
        else swprintf(t, 96, L"메이플 창 %d개", NG);
        RECT tr = { PX(12), 0, cr.right / 2, bar.bottom };
        DrawTextW(dc, t, -1, &tr, DT_SINGLELINE | DT_VCENTER | DT_LEFT);
        const wchar_t *lab[NB]; wchar_t b0[32], b1[32], b2[32], b3[32], b4[32], b5[48];
        swprintf(b0, 32, L"꽉 채우기 %ls", o_fill ? L"켬" : L"끔");
        swprintf(b1, 32, L"크게 보기 %ls", o_zoom ? L"켬" : L"끔");
        swprintf(b2, 32, L"맨 앞 고정 %ls", o_top ? L"켬" : L"끔");
        swprintf(b3, 32, L"알림 %ls", o_alert ? L"켬" : L"끔");
        if (g_every && snapFail) swprintf(b4, 32, L"화면 실시간 (%d초 안 됨)", g_every);
        else if (g_every) swprintf(b4, 32, L"화면 %d초마다", g_every); else swprintf(b4, 32, L"화면 실시간");
        lab[0] = b0; lab[1] = b1; lab[2] = b2; lab[3] = b3; lab[B_EVERY] = b4; lab[B_VCW] = b5; lab[B_FULL] = L"전체화면"; lab[B_HELP] = L"사용법 F1";
        static const wchar_t *NETS[] = { L" 연결 중", L"", L" 연결 안 됨", L" 없는 번호", L" 다시 받기" };
        if (g_pc > 0) swprintf(b5, 48, L"VCW PC %ld%ls", (long)g_pc, NETS[g_net]); else wcscpy(b5, L"VCW PC 번호");
        int x = cr.right - PX(6);
        for (int i = NB - 1; i >= 0; i--) {
            if (i == B_VCW && !g_server[0]) { SetRectEmpty(&btn[i]); continue; }
            SIZE sz; GetTextExtentPoint32W(dc, lab[i], (int)wcslen(lab[i]), &sz);
            int w = sz.cx + PX(22);
            RECT r = { x - w, PX(5), x, bar.bottom - PX(5) };
            btn[i] = r;
            int on = (i == 0 && o_fill) || (i == 1 && o_zoom) || (i == 2 && o_top) || (i == 3 && o_alert) || (i == B_EVERY && g_every) || (i == B_VCW && g_pc > 0 && g_net == N_OK);
            fill(dc, r, on ? RGB(70, 56, 10) : RGB(44, 48, 56));
            HBRUSH br = CreateSolidBrush(i <= B_VCW ? YEL : RGB(120, 126, 138)); FrameRect(dc, &r, br); DeleteObject(br);
            SetTextColor(dc, i <= B_VCW ? (on ? YEL : RGB(200, 200, 200)) : RGB(230, 232, 236));
            DrawTextW(dc, lab[i], -1, &r, DT_SINGLELINE | DT_VCENTER | DT_CENTER);
            x -= w + PX(6);
        }
    }
    if (NG == 0) {
        SelectObject(dc, fName); SetTextColor(dc, RGB(150, 155, 165));
        RECT r = cr; r.top = topbar();
        DrawTextW(dc, L"MapleStory 창을 기다리는 중...", -1, &r, DT_SINGLELINE | DT_VCENTER | DT_CENTER);
        return;
    }
    int hdr = PX(26);
    for (int i = 0; i < NG; i++) {
        RECT t = G[i].tile;
        RECT h = { t.left, t.top, t.right, t.top + hdr };
        fill(dc, h, RGB(24, 27, 33));
        RECT nb = { t.left, t.top, t.left + PX(i >= 9 ? 34 : 24), t.top + hdr };
        fill(dc, nb, YEL);
        wchar_t num[8]; swprintf(num, 8, L"%d", i + 1);
        SelectObject(dc, fNum); SetTextColor(dc, RGB(0, 0, 0));
        DrawTextW(dc, num, -1, &nb, DT_SINGLELINE | DT_VCENTER | DT_CENTER);
        RECT nr = { nb.right + PX(8), t.top, t.right - PX(4), t.top + hdr };
        SelectObject(dc, fName); SetTextColor(dc, RGB(240, 242, 245));
        DrawTextW(dc, G[i].name, -1, &nr, DT_SINGLELINE | DT_VCENTER | DT_LEFT | DT_END_ELLIPSIS);
        RECT body = { t.left, t.top + hdr, t.right, t.bottom };
        fill(dc, body, RGB(0, 0, 0));
        if (G[i].minimized) {
            SetTextColor(dc, RGB(150, 155, 165));
            DrawTextW(dc, L"최소화됨 - 클릭하면 열려요", -1, &body, DT_SINGLELINE | DT_VCENTER | DT_CENTER);
        } else if (g_every && G[i].snap && snapDC) {
            RECT m = G[i].img;
            BitBlt(dc, m.left, m.top, m.right - m.left, m.bottom - m.top, snapDC, m.left, m.top, SRCCOPY);
        } else if (g_every && !snapFail) {
            fill(dc, body, WAITC);
            SetTextColor(dc, RGB(150, 155, 165));
            DrawTextW(dc, L"화면 기다리는 중 (가려져 있으면 안 찍혀요)", -1, &body, DT_SINGLELINE | DT_VCENTER | DT_CENTER | DT_END_ELLIPSIS);
        }
    }
}

static void update_scale(void) {
    typedef UINT (WINAPI *GD)(HWND);
    GD f = (GD)GetProcAddress(GetModuleHandleW(L"user32.dll"), "GetDpiForWindow");
    UINT d = f ? f(gv) : 96; if (!d) d = 96;
    S = d / 96.0; make_fonts();
}

static void click_button(int b) {
    switch (b) {
    case B_FILL: o_fill = !o_fill; unzoom(); layout(); break;
    case B_ZOOM: o_zoom = !o_zoom; if (!o_zoom) unzoom(); break;
    case B_TOP: o_top = !o_top; set_top(); break;
    case B_ALERT: o_alert = !o_alert; break;
    case B_EVERY: { int k = 0; for (int i = 0; i < NEVERY; i++) if (EVERY[i] == g_every) k = i; set_every(EVERY[(k + 1) % NEVERY]); save_every(); break; }
    case B_VCW: ask_pc(); break;
    case B_FULL: toggle_full(); break;
    case B_HELP: MessageBoxW(gv, HELP, L"MapleTile", MB_ICONINFORMATION); break;
    }
    InvalidateRect(gv, NULL, FALSE);
}

#define HK_SHOW 1
static UINT tbMade;      /* 탐색기가 다시 켜지면 아이콘도 다시 */

static LRESULT CALLBACK wndproc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
    if (tbMade && m == tbMade) { if (waiting()) { trayOn = 0; tray(NIM_ADD, NULL); } return 0; }
    switch (m) {
    case WM_CREATE:
        gv = h; update_scale();
        RegisterHotKey(h, HK_SHOW, MOD_CONTROL | MOD_ALT | 0x4000, 'V');
        return 0;
    case WM_DPICHANGED: {
        RECT *r = (RECT *)lp;
        update_scale();
        SetWindowPos(h, NULL, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0; }
    case WM_SIZE: unzoom(); layout(); InvalidateRect(h, NULL, FALSE); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: {
        PAINTSTRUCT ps; HDC dc = BeginPaint(h, &ps);
        RECT cr; GetClientRect(h, &cr);
        HDC md = CreateCompatibleDC(dc); HBITMAP bm = CreateCompatibleBitmap(dc, cr.right, cr.bottom);
        HGDIOBJ ob = SelectObject(md, bm);
        paint(md, cr);
        BitBlt(dc, 0, 0, cr.right, cr.bottom, md, 0, 0, SRCCOPY);
        SelectObject(md, ob); DeleteObject(bm); DeleteDC(md);
        EndPaint(h, &ps); return 0; }
    case WM_TIMER:
        if (wp == T_SCAN) sync_games();
        else if (wp == T_SNAP) snap();
        else if (wp == T_SOON) { KillTimer(h, T_SOON); snap(); }
        else if (wp == T_TRIM) { if (g_trim) trim_all(); if (snapFail) set_every(g_every); }
        else if (wp == T_HOVER && o_zoom) {
            POINT p; GetCursorPos(&p);
            int i = -1;
            if (WindowFromPoint(p) == h && !(GetAsyncKeyState(VK_LBUTTON) & 0x8000)) { ScreenToClient(h, &p); i = hit(p); }
            ULONGLONG now = GetTickCount64();
            if (i != hoverIdx) { hoverIdx = i; hoverSince = now; }
            else if (i != zoomIdx && now - hoverSince >= 400) { if (i < 0) unzoom(); else zoom(i); }
        }
        return 0;
    case WM_LBUTTONUP: {
        POINT p = { GET_X_LPARAM(lp), GET_Y_LPARAM(lp) };
        if (!o_full && p.y < topbar()) { for (int b = 0; b < NB; b++) if (PtInRect(&btn[b], p)) click_button(b); return 0; }
        bring_game(hit(p));
        return 0; }
    case WM_KEYDOWN:
        switch (wp) {
        case 'F': click_button(B_FILL); break;
        case 'Z': click_button(B_ZOOM); break;
        case 'T': click_button(B_TOP); break;
        case 'A': click_button(B_ALERT); break;
        case 'S': click_button(B_EVERY); break;
        case 'R': sync_games(); snap(); break;
        case VK_F11: toggle_full(); break;
        case VK_ESCAPE: if (o_full) toggle_full(); break;
        case VK_F1: click_button(B_HELP); break;
        default:
            if (wp >= '1' && wp <= '9') bring_game((int)(wp - '1'));
            else if (wp == '0') bring_game(9);
        }
        return 0;
    case WM_ACTIVATE:
        if (LOWORD(wp) != WA_INACTIVE && o_top) set_top();
        if (LOWORD(wp) != WA_INACTIVE) snap_soon();      /* 게임을 보고 돌아오면 바로 새로 찍기 */
        break;
    case WM_HOTKEY: if (wp == HK_SHOW) show_viewer(); return 0;
    case WM_APP_SHOW: show_viewer(); return 0;
    case WM_APP_QUIT: DestroyWindow(h); return 0;
    case WM_APP_VCW:
        if (wp == 1) show_viewer(); else if (wp == 0) hide_viewer(); else InvalidateRect(h, NULL, FALSE);
        if (waiting()) tray(NIM_MODIFY, NULL);
        return 0;
    case WM_APP_TRAY:
        if (LOWORD(lp) == WM_LBUTTONUP) show_viewer();
        else if (LOWORD(lp) == WM_RBUTTONUP && !askW) {
            HMENU mn = CreatePopupMenu(); POINT p; GetCursorPos(&p);
            AppendMenuW(mn, MF_STRING, 1, g_hidden ? L"보이기" : L"숨기기");
            AppendMenuW(mn, MF_STRING, 2, L"PC 번호 바꾸기");
            AppendMenuW(mn, MF_STRING, 3, L"완전히 끄기");
            SetForegroundWindow(h);
            int c = (int)TrackPopupMenu(mn, TPM_RETURNCMD | TPM_RIGHTBUTTON, p.x, p.y, 0, h, NULL);
            DestroyMenu(mn);
            if (c == 1) { if (g_hidden) show_viewer(); else hide_viewer(); tray(NIM_MODIFY, NULL); }
            else if (c == 2) ask_pc();
            else if (c == 3) DestroyWindow(h);
        }
        return 0;
    case WM_CLOSE: {
        static int told = 0;
        if (!waiting()) break;
        hide_viewer();
        tray(NIM_MODIFY, told ? NULL : L"숨어서 기다려요. VCW에서 「켜기」를 누르면 나타나요. 완전히 끄려면 이 아이콘을 오른쪽 클릭하세요."); told = 1;
        return 0; }
    case WM_DESTROY:
        tray(NIM_DELETE, NULL);
        for (int i = 0; i < NG; i++) if (G[i].th) DwmUnregisterThumbnail(G[i].th);
        PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(h, m, wp, lp);
}

int WINAPI wWinMain(HINSTANCE hi, HINSTANCE hp, PWSTR cmd, int show) {
    (void)hp; (void)cmd; (void)show;
    int uninstall = 0, hid = 0, nums[2], nn = 0;
    int argc = 0;
    LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    for (int i = 1; argv && i < argc; i++) {
        if (_wcsicmp(argv[i], L"uninstall") == 0) uninstall = 1;
        else if (_wcsicmp(argv[i], L"wait") == 0) hid = 1;
        else if (_wcsicmp(argv[i], L"high") == 0) g_high = 1;
        else if (_wcsicmp(argv[i], L"nocpu") == 0) g_cpu = 0;
        else if (_wcsicmp(argv[i], L"notrim") == 0) g_trim = 0;
        else if (_wcsicmp(argv[i], L"nopower") == 0) g_power = 0;
        else if (nn < 2) { int v = _wtoi(argv[i]); if (v > 0 && v <= 20) nums[nn++] = v; }
    }
    if (nn == 2) { g_cols = nums[0]; g_rows = nums[1]; }
    set_dpi_aware();

    if (uninstall) {
        del_autostart(); RegDeleteKeyW(HKEY_CURRENT_USER, CFGKEY);
        HWND o = FindWindowW(L"MapleTileView", NULL); if (o) { PostMessageW(o, WM_APP_QUIT, 0, 0); PostMessageW(o, WM_CLOSE, 0, 0); }
        MessageBoxW(NULL, L"MapleTile을 끄고 설정을 지웠어요.", L"MapleTile", MB_ICONINFORMATION);
        return 0;
    }
    HANDLE mtx = CreateMutexW(NULL, TRUE, L"Local\\MapleTile_Running");
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        HWND o = FindWindowW(L"MapleTileView", NULL);
        if (o) { AllowSetForegroundWindow(ASFW_ANY); PostMessageW(o, WM_APP_SHOW, 0, 0); }
        return 0;
    }
    (void)mtx;
    load_every(); load_vcw();
    g_wake = CreateEventW(NULL, FALSE, FALSE, NULL); tbMade = RegisterWindowMessageW(L"TaskbarCreated");

    set_power();
    del_autostart();

    WNDCLASSW wc = {0};
    wc.lpfnWndProc = wndproc; wc.hInstance = hi; wc.lpszClassName = L"MapleTileView";
    wc.hCursor = LoadCursor(NULL, IDC_HAND);
    wc.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1));
    RegisterClassW(&wc);
    HWND h = CreateWindowExW(0, L"MapleTileView", L"MapleTile", WS_OVERLAPPEDWINDOW,
                             CW_USEDEFAULT, CW_USEDEFAULT, 1280, 800, NULL, NULL, hi, NULL);
    BOOL dark = TRUE; DwmSetWindowAttribute(h, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, &dark, sizeof dark);
    if (hid && waiting()) g_hidden = 1;
    else { show_viewer(); sync_games(); }
    if (waiting()) tray(NIM_ADD, NULL);
    if (g_server[0]) {
        HANDLE t = CreateThread(NULL, 0, vcw_loop, h, 0, NULL); if (t) CloseHandle(t);
        if (g_pc <= 0) ask_pc();
    }
    MSG m;
    while (GetMessageW(&m, NULL, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
    return 0;
}
