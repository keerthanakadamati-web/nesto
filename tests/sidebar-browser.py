import asyncio, json, sys
from pathlib import Path
from playwright.async_api import async_playwright

async def main():
    config = json.loads(Path(sys.argv[1]).read_text())
    out = Path('/tmp/browser/sidebar-access'); out.mkdir(parents=True, exist_ok=True)
    admin_links = {'Dashboard':'/dashboard','Owners':'/owners','Flats':'/flats','Tenants':'/tenants','Announcements':'/announcements','Maintenance':'/maintenance','Payments':'/payments','Expenses':'/expenses','Corporate Fund':'/fund','Reports':'/reports','Proposals / History':'/approvals','Settings':'/settings'}
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for role in ['admin','president','secretary','treasurer','resident']:
            context = await browser.new_context(viewport={'width':1280,'height':1800})
            page = await context.new_page(); errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            await page.goto('http://localhost:8080')
            await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[config['storageKey'],json.dumps(config['sessions'][role])])
            await page.goto('http://localhost:8080/dashboard',wait_until='networkidle')
            nav = page.get_by_role('navigation',name='Pages',exact=True)
            if role in ['admin','president','secretary']:
                for label, path in admin_links.items():
                    link = nav.get_by_role('link',name=label,exact=True)
                    assert await link.get_attribute('href') == path
                    await link.click(); await page.wait_for_url('**'+path); await page.wait_for_load_state('networkidle')
                    await page.get_by_text('Loading dashboard…',exact=True).wait_for(state='detached')
                    if path == '/settings':
                        await page.get_by_text('Society UPI details',exact=True).wait_for()
                    assert await page.locator('main').count() > 0
                    assert await nav.locator('[aria-current="page"]').count() == 1
                    assert await page.get_by_text('Administrative access is required',exact=False).count() == 0
                    if path in ['/owners','/tenants','/maintenance','/payments']:
                        await page.get_by_text(config['flatNumber'],exact=True).wait_for()
                assert await nav.get_by_role('button',name='Complaints',exact=True).is_disabled()
                assert await nav.get_by_role('button',name='Documents',exact=True).is_disabled()
                await page.screenshot(path=str(out/f'{role}.png'))
                if role == 'secretary':
                    await nav.get_by_role('link',name='Tenants',exact=True).click()
                    row = page.locator('div.grid').filter(has=page.get_by_text(config['flatNumber'],exact=True)).last
                    await row.get_by_role('button',name='Edit',exact=True).click()
                    await page.get_by_role('textbox',name='Tenant name',exact=True).fill('Proposed tenant')
                    await page.get_by_role('button',name='Save',exact=True).click()
                    await page.get_by_role('button',name='Save',exact=True).wait_for(state='detached')
                    await nav.get_by_role('link',name='Proposals / History',exact=True).click()
                    await page.get_by_role('textbox',name='Search history',exact=True).fill(config['flatNumber'])
                    await page.get_by_text('Proposed tenant',exact=True).wait_for()
                    await page.screenshot(path=str(out/'secretary-proposal.png'))
                if role == 'president':
                    await nav.get_by_role('link',name='Proposals / History',exact=True).click()
                    await page.get_by_role('heading',name='Pending Approvals',exact=True).wait_for()
                    assert await page.get_by_role('button',name='Approve',exact=True).count() >= 1
                if role == 'admin':
                    await nav.get_by_role('link',name='Proposals / History',exact=True).click()
                    assert await page.get_by_role('button',name='Approve',exact=True).count() == 0
            else:
                for path in ['/owners','/flats','/tenants','/settings','/approvals']:
                    assert await nav.locator('a[href="'+path+'"]').count() == 0
                if role == 'treasurer':
                    for name in ['Maintenance','Payments']:
                        await nav.get_by_role('link',name=name,exact=True).click()
                        await page.get_by_text(config['flatNumber'],exact=True).wait_for()
                    assert await page.get_by_role('button',name='Record cash',exact=True).first.is_disabled()
                for path in ['/owners','/tenants','/settings','/flats']:
                    await page.goto('http://localhost:8080'+path,wait_until='networkidle')
                    await page.wait_for_url('**/my-flat')
                    assert await page.get_by_text(config['flatNumber'],exact=True).count() == 0
                await page.goto('http://localhost:8080/approvals',wait_until='networkidle')
                await page.get_by_text('Administrative access is required to view these changes.',exact=True).wait_for()
                await page.screenshot(path=str(out/f'{role}-denied.png'))
            assert not errors, 'Unexpected page runtime error'
            print(role+': menu, page access and permission controls verified')
            await context.close()
        await browser.close()

asyncio.run(main())