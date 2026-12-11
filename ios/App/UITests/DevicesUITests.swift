import XCTest

/// 电脑与设备 (docs/devices-prd.md) against the demo host on an iPhone
/// simulator: with one computer the list's first row is just the assistant
/// and the last row is 电脑与设备; with two, each computer has a section
/// under its name, and a row of the other one opens there; the page lists the computers and the devices paired
/// with the current one, shows 添加设备's QR code and link, and asks in place
/// before taking a device off (never this one).
final class DevicesUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testOneComputerShowsNothingMultiHostButTheQuietLastRow() throws {
        let app = launch(["-demoScreen", "list"])
        XCTAssertTrue(app.descendants(matching: .any)["row-palo"].waitForExistence(timeout: 15), "no list")
        XCTAssertFalse(app.buttons["host-tab-demo-1"].exists, "a computer's tab with one computer")
        let devices = app.descendants(matching: .any)["row-devices"]
        devices.swipeUpUntilVisible(in: app)
        XCTAssertTrue(devices.exists, "no 主机与设备 row")
        attach(app, "list-one-host")
    }

    @MainActor
    func testTwoComputersAreTabsAndEitherOpens() throws {
        let app = launch(["-demoScreen", "list", "-demoHosts", "2"])
        let first = app.buttons["host-tab-demo-1"], second = app.buttons["host-tab-demo-2"]
        XCTAssertTrue(first.waitForExistence(timeout: 15) && second.exists, "no tab per computer")
        XCTAssertTrue(first.isSelected, "the window's computer isn't the tab picked")
        attach(app, "list-two-hosts")
        // The other computer's tab turns the list to it.
        second.tap()
        let other = app.descendants(matching: .any)["row-palo@demo-2"]
        XCTAssertTrue(other.waitForExistence(timeout: 10), "the second computer's list isn't shown")
        XCTAssertTrue(second.isSelected)
        // A swipe goes back to the first.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)),
                   withVelocity: .fast, thenHoldForDuration: 0)
        let turnedBack = expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: first)
        wait(for: [turnedBack], timeout: 10)
        attach(app, "swiped-back")
        // Its assistant opens from its row.
        app.descendants(matching: .any)["row-palo@demo-1"].tap()
        XCTAssertTrue(app.buttons["title-orb"].waitForExistence(timeout: 10), "its assistant didn't open")
    }

    @MainActor
    func testTheDevicesPageAddsWithACodeAndAsksBeforeRemoving() throws {
        let app = launch(["-demoScreen", "devices"])
        XCTAssertTrue(app.navigationBars.staticTexts["主机与设备"].waitForExistence(timeout: 15), "the page didn't open")
        XCTAssertTrue(text(app, "我的助理").exists)
        XCTAssertTrue(text(app, "连着这台主机的设备").exists)
        let ipad = app.descendants(matching: .any)["device-dev-ipad"]
        XCTAssertTrue(ipad.waitForExistence(timeout: 10), "the devices didn't load")
        XCTAssertTrue(app.descendants(matching: .any)["device-dev-this"].label.contains("这台"), "this device isn't marked")
        attach(app, "devices-page")

        // This one can't be removed here.
        app.descendants(matching: .any)["device-dev-this"].press(forDuration: 1.2)
        XCTAssertFalse(app.buttons["移除"].waitForExistence(timeout: 2), "this device offers 移除")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()

        // Another one: asked in place first.
        ipad.press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["移除"].waitForExistence(timeout: 5), "no 移除 on another device")
        app.buttons["移除"].tap()
        XCTAssertTrue(text(app, "移除「iPad」？").waitForExistence(timeout: 5), "not asked first")
        XCTAssertTrue(ipad.exists, "removed without asking")
        attach(app, "devices-remove-asked")
        app.buttons["移除"].firstMatch.tap()
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: ipad)
        waitForExpectations(timeout: 5)

        // 添加设备: the QR code, the link, the countdown.
        app.buttons["add-device"].tap()
        XCTAssertTrue(app.images["device-qr"].waitForExistence(timeout: 10), "no QR code")
        XCTAssertTrue(text(app, "用另一台设备扫码，或者在那台设备上点开链接").exists)
        XCTAssertTrue(app.staticTexts["invite-expiry"].label.hasPrefix("还剩"), "no countdown")
        XCTAssertTrue(app.buttons["invite-copy"].exists && app.buttons["共享"].exists, "no 拷贝 / 共享")
        attach(app, "devices-add-qr")
    }

    /// Screenshots for review, light and dark: the list with one computer
    /// and with two (its menu open), 电脑与设备, 添加设备, a Pal's [+].
    @MainActor
    func testScreenshotsLightAndDark() throws {
        for look in ["light", "dark"] {
            var app = launch(["-demoScreen", "list", "-demoAppearance", look])
            XCTAssertTrue(app.descendants(matching: .any)["row-palo"].waitForExistence(timeout: 15))
            sleep(2)
            attach(app, "list-one-host-\(look)")
            let devices = app.descendants(matching: .any)["row-devices"]
            devices.swipeUpUntilVisible(in: app)
            sleep(1)
            attach(app, "list-one-host-end-\(look)")
            app.terminate()

            app = launch(["-demoScreen", "list", "-demoHosts", "2", "-demoAppearance", look])
            XCTAssertTrue(app.buttons["host-tab-demo-2"].waitForExistence(timeout: 15))
            sleep(2)
            attach(app, "list-two-hosts-\(look)")
            app.terminate()

            app = launch(["-demoScreen", "devices", "-demoHosts", "2", "-demoAppearance", look])
            XCTAssertTrue(app.descendants(matching: .any)["device-dev-ipad"].waitForExistence(timeout: 15))
            sleep(1)
            attach(app, "devices-\(look)")
            app.buttons["add-device"].tap()
            XCTAssertTrue(app.images["device-qr"].waitForExistence(timeout: 10))
            sleep(1)
            attach(app, "devices-add-qr-\(look)")
            app.terminate()

            app = launch(["-demoScreen", "pal", "-demoPal", "pal-site", "-demoAppearance", look])
            let plus = app.buttons["添加照片或文件"].firstMatch
            XCTAssertTrue(plus.waitForExistence(timeout: 15))
            sleep(2)
            plus.tap()
            XCTAssertTrue(app.buttons["照片"].waitForExistence(timeout: 5))
            sleep(1)
            attach(app, "pal-plus-\(look)")
            app.terminate()
        }
    }

    @MainActor
    private func attach(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    @MainActor
    private func text(_ app: XCUIApplication, _ s: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", s, s)).firstMatch
    }

    @MainActor
    private func launch(_ args: [String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN", "-demo", "YES"] + args
        app.launch()
        return app
    }
}

private extension XCUIElement {
    /// Scrolls the app's list up until this is on screen (a few swipes at most).
    @MainActor
    func swipeUpUntilVisible(in app: XCUIApplication) {
        for _ in 0..<6 where !(exists && isHittable) {
            app.swipeUp()
        }
    }
}
