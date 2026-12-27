// swift-tools-version: 5.9
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "latice",
    platforms: [.iOS("16.0")],
    products: [
        .iOSApplication(
            name: "latice",
            targets: ["AppModule"],
            bundleIdentifier: "app.latice.playground",
            displayVersion: "0.1.0",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.orange),
            supportedDeviceFamilies: [.pad, .phone],
            supportedInterfaceOrientations: [
                .portrait, .landscapeRight, .landscapeLeft,
                .portraitUpsideDown(.when(deviceFamilies: [.pad]))
            ],
            additionalInfoPlistContentFilePath: "AppSettings.plist"
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            path: ".",
            exclude: ["AppSettings.plist"],
            resources: [.process("Assets.xcassets"), .copy("www"), .copy("PrivacyInfo.xcprivacy")]
        )
    ],
    swiftLanguageVersions: [.v5]
)
