import os
from pathlib import Path

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
    page = browser.new_page()
    page.add_script_tag(
        path=str(Path("custom_components/matter_network_monitor/card.js"))
    )
    page.evaluate("""() => {
        let c=document.body.appendChild(document.createElement('matter-network-monitor'));
        c.setConfig({});
        c.hass={states:{
            "sensor.matter_network_health":{state:"75",attributes:{ready:true,map_available:true,links:[1,2],trend:Array(720).fill(95),tips:["Router im Flur prüfen"],total:2,offline:0,weak:1,borders:1}},
            "sensor.matter_link_1":{state:"weak",attributes:{node_id:1,has_battery:true,battery:0,area:"Flur",name:"Flur <img src=x>",online:true,network:"thread",role:"end_device",weak:true,rssi:-88,quality:1,neighbors:1,failures:2,moves:0,links:[{name:"Dose",quality:1}]}},
            "sensor.matter_link_2":{state:"strong",attributes:{node_id:2,name:"Dose",online:true,role:"router",quality:3}}
        }};
    }""")
    for w in [360, 820, 1130]:
        page.set_viewport_size({"width": w, "height": 850})
        page.get_by_text("Alle", exact=True).click()
        assert page.locator("summary").count() == 2
        page.locator("input").press_sequentially("Dose")
        assert page.locator("summary").count() == 1
        page.locator("input").fill("")
        page.locator("select").select_option(label="Flur")
        assert page.locator("summary").count() == 1
        page.locator("select").select_option(label="Alle Räume")
        assert not page.locator("img").count()
        page.get_by_text("Batterie", exact=True).click()
        assert page.locator("summary").count() == 1
        assert page.locator(".charge.low").inner_text() == "0 %"
        page.get_by_text("Auffällig", exact=True).click()
        assert page.locator("summary").count() == 1
        page.locator("summary").click()
        page.get_by_text("30 Tage").click()
        assert page.locator("figure i").count() == 30
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.get_by_role("button", name="Router", exact=True).click()
        assert page.locator("summary").count() == 1
        print("Card OK", w)
    browser.close()
