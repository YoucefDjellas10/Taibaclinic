import { reactive } from "@odoo/owl";
import { browser } from "@web/core/browser/browser";

const STORAGE_KEY = "main_menu.sidebar_collapsed";

function readCollapsed() {
    try {
        const value = browser.localStorage.getItem(STORAGE_KEY);
        if (value !== null) {
            return value === "1";
        }
    } catch {
        // localStorage unavailable (private mode...): fall back to the default below
    }
    // No saved preference: collapsed by default on tablets
    return window.innerWidth < 992;
}

/**
 * Shared state between the sidebar and the navbar (mobile toggle button).
 */
export const sidebarState = reactive({
    collapsed: readCollapsed(),
    drawerOpen: false,
});

export function toggleCollapsed() {
    sidebarState.collapsed = !sidebarState.collapsed;
    try {
        browser.localStorage.setItem(STORAGE_KEY, sidebarState.collapsed ? "1" : "0");
    } catch {
        // preference simply won't survive a reload
    }
}

export function toggleDrawer() {
    sidebarState.drawerOpen = !sidebarState.drawerOpen;
}

export function closeDrawer() {
    sidebarState.drawerOpen = false;
}
