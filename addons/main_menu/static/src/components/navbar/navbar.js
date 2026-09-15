import { patch } from "@web/core/utils/patch";
import { NavBar } from "@web/webclient/navbar/navbar";
import { toggleDrawer } from "@main_menu/components/sidebar/sidebar_store";

patch(NavBar.prototype, {
    setup() {
        super.setup();
        const root = this.menuService.getMenuAsTree("root").childrenTree;
        this.menuApp = root.find(app => app.xmlid === "main_menu.main_menu_root");
    },
    onClickMenu() {
        this._onMenuClicked(this.menuApp);
    },
    onToggleMainSidebar() {
        toggleDrawer();
    },
});
