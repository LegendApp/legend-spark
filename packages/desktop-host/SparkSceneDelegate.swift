// iOS 27 requires the scene life cycle, which Expo SDK 55's template does not use yet. The app has one window, so its
// scene starts React Native and passes its events to the app delegate, where Expo and React Native expect them.
@objc(SparkSceneDelegate)
final class SparkSceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate { UIApplication.shared.delegate as! AppDelegate }

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window
    appDelegate.reactNativeFactory?.startReactNative(withModuleName: "main", in: window, launchOptions: launchOptions(for: connectionOptions))

    self.scene(scene, openURLContexts: connectionOptions.urlContexts)
    for activity in connectionOptions.userActivities { self.scene(scene, continue: activity) }
  }

  func sceneDidDisconnect(_ scene: UIScene) {
    appDelegate.window = nil
    window = nil
  }

  // Linking.getInitialURL() reads these launch options. A scene gets the same values in another form.
  private func launchOptions(for connectionOptions: UIScene.ConnectionOptions) -> [UIApplication.LaunchOptionsKey: Any]? {
    var options: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let context = connectionOptions.urlContexts.first {
      options[.init(rawValue: "UIApplicationLaunchOptionsURLKey")] = context.url
    }
    if let activity = connectionOptions.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb }) {
      options[.init(rawValue: "UIApplicationLaunchOptionsUserActivityDictionaryKey")] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": activity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": activity,
      ]
    }
    return options.isEmpty ? nil : options
  }

  func sceneDidBecomeActive(_ scene: UIScene) { appDelegate.applicationDidBecomeActive(UIApplication.shared) }
  func sceneWillResignActive(_ scene: UIScene) { appDelegate.applicationWillResignActive(UIApplication.shared) }
  func sceneWillEnterForeground(_ scene: UIScene) { appDelegate.applicationWillEnterForeground(UIApplication.shared) }
  func sceneDidEnterBackground(_ scene: UIScene) { appDelegate.applicationDidEnterBackground(UIApplication.shared) }

  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    for context in contexts {
      // JavaScript copies the file later, so access must last until then. iOS reclaims it when the app exits. The call
      // returns false for files in the app's own folders, which need no permission.
      if context.url.isFileURL { _ = context.url.startAccessingSecurityScopedResource() }
      var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
      options[.sourceApplication] = context.options.sourceApplication
      options[.annotation] = context.options.annotation
      _ = appDelegate.application(UIApplication.shared, open: context.url, options: options)
    }
  }

  func scene(_ scene: UIScene, continue activity: NSUserActivity) {
    _ = appDelegate.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
  }
}
