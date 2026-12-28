// Fabric boundary shim; all component implementation below is loaded from the reviewed source.

#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <CoreImage/CoreImage.h>
#import <objc/runtime.h>
#import <TargetConditionals.h>
#import "RNSparkSplitViewUpdates.h"
#include <cassert>
static NSString *const RCTContentDidAppearNotification=@"RCTContentDidAppearNotification";
static NSString *const RCTJavaScriptDidFailToLoadNotification=@"RCTJavaScriptDidFailToLoadNotification";
#include <memory>
#include <string>
#include <vector>
namespace facebook::react {
struct Props {using Shared=std::shared_ptr<const Props>;virtual ~Props()=default;};
struct SidebarSplitViewProps:Props {
 std::string appearance="system",contentTitlebarMaterial="none",contentTitlebarOverlayColor,sidebarTitlebarOverlayColor,contentGlassTintColor,sharedGlassTintColor,dividerColor,dividerColorDark;
 double sidebarWidth=180,sidebarMinWidth=180,contentMinWidth=320,listWidth=240,listMinWidth=240,inspectorWidth=0,inspectorMinWidth=220,contentTitlebarHeight=0,contentTitlebarOverlayOpacity=0,sidebarTitlebarOverlayOpacity=0,contentGlassTintOpacity=0,sharedGlassTintOpacity=0;
 bool hasList=false,sidebarCollapsed=false,hasInspector=false,inspectorCollapsed=false,contentGlassUnderSidebar=false,startupPending=false;
};
struct EventEmitter {using Shared=std::shared_ptr<const EventEmitter>;virtual ~EventEmitter()=default;};
struct ViewEventEmitter:EventEmitter {};
using Float=float;
struct Point {Float x=0,y=0;bool operator==(const Point&)const=default;};
struct Size {Float width=0,height=0;bool operator==(const Size&)const=default;};
struct Rect {Point origin;Size size;bool operator==(const Rect&)const=default;};
struct Insets {Float top=0,left=0,bottom=0,right=0;bool operator==(const Insets&)const=default;};
enum class LayoutDirection{Undefined,LeftToRight,RightToLeft};
struct LayoutMetrics {Rect frame;Insets contentInsets,borderWidth,overflowInset;LayoutDirection layoutDirection=LayoutDirection::Undefined;bool operator==(const LayoutMetrics&)const=default;};
static LayoutMetrics EmptyLayoutMetrics{};
using ComponentDescriptorProvider=int;
struct SidebarSplitViewComponentDescriptor {};
template<class T>int concreteComponentDescriptorProvider(){return 0;}
}
namespace facebook::react {
class SidebarSplitViewEventEmitter : public ViewEventEmitter {
 public:
  using ViewEventEmitter::ViewEventEmitter;

  struct OnSidebarCollapsedChange {
      bool collapsed;
    };

  struct OnSplitViewDidResize {
      double contentHeight;
    double contentWidth;
    double contentX;
    double contentY;
    double height;
    double inspectorHeight;
    double inspectorWidth;
    double inspectorX;
    double inspectorY;
    bool isLayoutReady;
    bool isVertical;
    double listHeight;
    double listWidth;
    double listX;
    double listY;
    double sidebarHeight;
    double sidebarWidth;
    double sidebarX;
    double sidebarY;
    };
  void onSidebarCollapsedChange(OnSidebarCollapsedChange value) const;
  struct OnInspectorCollapsedChange { bool collapsed; };
  void onInspectorCollapsedChange(OnInspectorCollapsedChange value) const;

  void onSplitViewDidResize(OnSplitViewDidResize value) const;
};
}

using namespace facebook::react;
static std::vector<bool> changes;
static std::vector<SidebarSplitViewEventEmitter::OnSplitViewDidResize> resizes;
static std::vector<bool> inspectorChanges;
void SidebarSplitViewEventEmitter::onInspectorCollapsedChange(OnInspectorCollapsedChange e)const{inspectorChanges.push_back(e.collapsed);}
void SidebarSplitViewEventEmitter::onSidebarCollapsedChange(OnSidebarCollapsedChange e)const{changes.push_back(e.collapsed);}
void SidebarSplitViewEventEmitter::onSplitViewDidResize(OnSplitViewDidResize e)const{resizes.push_back(e);}
@protocol RCTSidebarSplitViewViewProtocol @end
@protocol RCTComponentViewProtocol @end
static int RNComponentViewUpdateMaskLayoutMetrics=1;
@interface RCTViewComponentView:NSView<RCTComponentViewProtocol>{
 @public Props::Shared _props;EventEmitter::Shared _eventEmitter;
}
- (void)updateProps:(Props::Shared const&)p oldProps:(Props::Shared const&)old;
- (void)updateEventEmitter:(EventEmitter::Shared const&)emitter;
- (void)updateLayoutMetrics:(const LayoutMetrics&)m oldLayoutMetrics:(const LayoutMetrics&)old;
- (void)finalizeUpdates:(int)mask;
- (void)setBackgroundColor:(NSColor*)color;
- (void)mountChildComponentView:(RCTViewComponentView*)child index:(NSInteger)i;
- (void)unmountChildComponentView:(RCTViewComponentView*)child index:(NSInteger)i;
- (void)layoutSubviews;
- (void)prepareForRecycle;
@end
@implementation RCTViewComponentView
- (void)updateProps:(Props::Shared const&)p oldProps:(Props::Shared const&)old{_props=p;}
- (void)updateEventEmitter:(EventEmitter::Shared const&)e{_eventEmitter=e;}
- (void)updateLayoutMetrics:(const LayoutMetrics&)m oldLayoutMetrics:(const LayoutMetrics&)old{self.frame=NSMakeRect(m.frame.origin.x,m.frame.origin.y,m.frame.size.width,m.frame.size.height);}
- (void)finalizeUpdates:(int)mask{}
- (void)setBackgroundColor:(NSColor*)color{}
- (void)mountChildComponentView:(RCTViewComponentView*)c index:(NSInteger)i{}
- (void)unmountChildComponentView:(RCTViewComponentView*)c index:(NSInteger)i{}
- (void)layoutSubviews{}
- (void)prepareForRecycle{_eventEmitter.reset();}
@end
#define RCTUIView RCTViewComponentView
@interface RNSidebarSplitViewComponent:RCTViewComponentView @end

// ACTUAL_IMPLEMENTATION

static void spin(){NSDate *until=[NSDate dateWithTimeIntervalSinceNow:0.06];while(until.timeIntervalSinceNow>0)[[NSRunLoop currentRunLoop]runMode:NSDefaultRunLoopMode beforeDate:until];}
int main(){@autoreleasepool{
 [NSApplication sharedApplication];
 for (bool collapsed : {true, false}) {
   NSDictionary *config = @{@"sidebarWidth": @220, @"sidebarMinWidth": @180, @"contentMinWidth": @320, @"sidebarCollapsed": @(collapsed)};
   auto *startup = [[RNSidebarSplitViewStartupView alloc] initWithFrame:NSMakeRect(0,0,1000,600) configuration:config];
   NSView *body = [startup valueForKey:@"content"];
   for (CGFloat width : {1000., 863.}) {
     [startup setFrameSize:NSMakeSize(width, 600)];
     [startup layout];
     NSRect frame = [startup convertRect:body.bounds fromView:body];
     assert(fabs(NSMinX(frame) - (collapsed ? 0 : 220)) <= 1);
     assert(fabs(NSMaxX(frame) - width) <= 1);
   }
 }
 RNSidebarSplitViewComponent *v=[[RNSidebarSplitViewComponent alloc]initWithFrame:NSMakeRect(0,0,1000,600)];
 NSWindow *w=[[NSWindow alloc]initWithContentRect:NSMakeRect(0,0,1000,600) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];w.contentView=v;
 [v updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
 auto props=std::make_shared<SidebarSplitViewProps>();[v updateProps:props oldProps:v->_props];
 RCTViewComponentView *sidebar=[RCTViewComponentView new],*content=[RCTViewComponentView new],*list=[RCTViewComponentView new];
 [v mountChildComponentView:sidebar index:0];[v mountChildComponentView:content index:1];
 [v layout];spin();
 NSSplitViewController *controller=[v valueForKey:@"splitViewController"];
 [controller.splitView setPosition:260 ofDividerAtIndex:0];[v layout];spin();
 // AppKit can report an animation target origin before its width catches up. Do not replace owned frames.
 NSView *contentContainer=[v valueForKey:@"contentContainer"], *sidebarContainer=[v valueForKey:@"sidebarContainer"];
 NSRect settledContent=contentContainer.frame, draggedSidebar=sidebarContainer.frame;
 [v setValue:@YES forKey:@"layingOutSplitView"];
 NSRect transitionalContent=settledContent;transitionalContent.origin.x=v.bounds.size.width;
 contentContainer.frame=transitionalContent;
 [v setValue:@NO forKey:@"layingOutSplitView"];
 size_t beforeTransition=resizes.size();
 v.needsLayout=NO;
 [v publishSplitViewLayoutAllowEstimatedReady:NO];
 assert(NSEqualRects(contentContainer.frame,transitionalContent));
 assert(NSEqualRects(sidebarContainer.frame,draggedSidebar));
 assert(resizes.size()==beforeTransition && v.needsLayout);
 [v setValue:@YES forKey:@"layingOutSplitView"];contentContainer.frame=settledContent;
 [v setValue:@NO forKey:@"layingOutSplitView"];
 [v layout];
 assert(resizes.back().isLayoutReady && fabs(resizes.back().sidebarWidth-draggedSidebar.size.width)<0.5);
 puts("PASS transitional AppKit geometry preserves dragged frames and emits no estimated resize");
 // Direct AppKit transitions avoid an unfinished toggleSidebar animation in this hidden-window fixture.
 auto checkCollapsed=[&](bool expected){ assert(controller.splitViewItems[0].collapsed==expected); assert(!resizes.empty()); assert((resizes.back().sidebarWidth==0)==expected); assert(sidebar.hidden==expected); assert((sidebar.frame.size.width==0)==expected); };
 controller.splitViewItems[0].collapsed=!controller.splitViewItems[0].collapsed;spin();[v layout];checkCollapsed(true);assert(changes==std::vector<bool>{true});
 [v updateProps:props oldProps:props];[v layout];spin();checkCollapsed(true);assert(changes.size()==1);

 [v unmountChildComponentView:sidebar index:0];assert(!sidebar.superview && !sidebar.hidden && sidebar.autoresizingMask==NSViewNotSizable);sidebar=[RCTViewComponentView new];
 [v mountChildComponentView:sidebar index:0];
 assert(sidebar.hidden && sidebar.frame.size.width==0);
 spin();checkCollapsed(true);
 puts("PASS full component collapsed child replacement has zero width immediately");

 auto echoed=std::make_shared<SidebarSplitViewProps>(*props);echoed->sidebarCollapsed=true;
 [v updateProps:echoed oldProps:props];spin();checkCollapsed(true);assert(changes.size()==1);
 controller.splitViewItems[0].collapsed=!controller.splitViewItems[0].collapsed;spin();[v layout];checkCollapsed(false);assert(changes==std::vector<bool>({true,false}));
 [v updateProps:echoed oldProps:echoed];[v layout];spin();checkCollapsed(false);

 double restored=resizes.back().sidebarWidth;
 auto expandEcho=std::make_shared<SidebarSplitViewProps>(*echoed);expandEcho->sidebarCollapsed=false;
 [v updateProps:expandEcho oldProps:echoed];spin();
 printf("Expanded sidebar width before echo=%.1f after echo=%.1f\n",restored,resizes.back().sidebarWidth);
 assert(fabs(restored-resizes.back().sidebarWidth)<0.5);
 echoed=expandEcho;
 puts("PASS full component controlled echo preserves user divider width");

 auto withList=std::make_shared<SidebarSplitViewProps>(*echoed);withList->hasList=true;
 [v updateProps:withList oldProps:echoed];[v mountChildComponentView:list index:2];spin();

 [controller.splitView setPosition:260 ofDividerAtIndex:0];
 [controller.splitView setPosition:601 ofDividerAtIndex:1];[v layout];spin();
 controller.splitViewItems[0].collapsed=!controller.splitViewItems[0].collapsed;spin();[v layout];checkCollapsed(true);assert(resizes.back().listWidth>0);printf("Collapsed list origin=%.1f\n",resizes.back().listX);
 double draggedList=resizes.back().listWidth;
 auto listEcho=std::make_shared<SidebarSplitViewProps>(*withList);listEcho->sidebarCollapsed=true;
 [v updateProps:listEcho oldProps:withList];spin();
 printf("Collapsed list width before echo=%.1f after echo=%.1f\n",draggedList,resizes.back().listWidth);
 assert(fabs(draggedList-resizes.back().listWidth)<0.5);

 puts("PASS full three-pane collapse echo preserves dragged list width");

 // A prop arriving before native observation owns the state and must not report a native change.
 size_t eventCount=changes.size();
 [v setValue:@YES forKey:@"layingOutSplitView"];
 controller.splitViewItems[0].collapsed=false;
 [v setValue:@NO forKey:@"layingOutSplitView"];
 auto winning=std::make_shared<SidebarSplitViewProps>(*listEcho);winning->sidebarCollapsed=false;
 [v updateProps:winning oldProps:listEcho];spin();checkCollapsed(false);assert(changes.size()==eventCount);
 // Exercise synchronous split-view changes in the same prop commit, with the observer installed.
 auto current=winning;
 for(int i=0;i<4;i++) {
   auto next=std::make_shared<SidebarSplitViewProps>(*current);
   next->hasList=!current->hasList;next->sidebarCollapsed=!current->sidebarCollapsed;
   size_t resizeCount=resizes.size();
   [v updateProps:next oldProps:current];spin();
   assert(controller.splitViewItems[0].collapsed==next->sidebarCollapsed);assert(changes.size()==eventCount);
   assert(resizes.size()==resizeCount+1);
   const auto &settled=resizes.back();
   NSView *listContainer=[v valueForKey:@"listContainer"], *contentContainer=[v valueForKey:@"contentContainer"];
   assert(fabs(settled.contentWidth-contentContainer.bounds.size.width)<0.5);
   assert(fabs(settled.listWidth-(next->hasList ? listContainer.bounds.size.width : 0))<0.5);
   assert(fabs(settled.listX-(next->hasList ? [listContainer convertRect:listContainer.bounds toView:v].origin.x : 0))<0.5);
   current=next;
 }
 puts("PASS full component changed props win before observation and alongside list insertion/removal with one settled resize");
 // A controlled echo can equal the adopted state while winning over a newer unobserved opposite native toggle.
 controller.splitViewItems[0].collapsed=true;spin();[v layout];checkCollapsed(true);
 eventCount=changes.size();
 [v setValue:@YES forKey:@"layingOutSplitView"];controller.splitViewItems[0].collapsed=false;
 [v setValue:@NO forKey:@"layingOutSplitView"];
 auto winningEcho=std::make_shared<SidebarSplitViewProps>(*current);winningEcho->sidebarCollapsed=true;
 size_t resizeCount=resizes.size();
 [v updateProps:winningEcho oldProps:current];spin();checkCollapsed(true);
 assert(changes.size()==eventCount && resizes.size()==resizeCount+1);
 puts("PASS full component winning echo forces one settled layout for unobserved native toggle");
 [v prepareForRecycle];spin();assert(!controller.splitViewItems[0].collapsed);assert(!content.superview && content.autoresizingMask==NSViewNotSizable);
 changes.clear();resizes.clear();[v updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
 auto fresh=std::make_shared<SidebarSplitViewProps>();[v updateProps:fresh oldProps:v->_props];
 [v mountChildComponentView:sidebar index:0];[v mountChildComponentView:content index:1];[v layout];spin();checkCollapsed(false);assert(changes.empty());
 controller.splitViewItems[0].collapsed=!controller.splitViewItems[0].collapsed;spin();[v layout];checkCollapsed(true);assert(changes==std::vector<bool>{true});
 puts("PASS full component recycle resets prop/native state and next lifetime emits once");
 {
   // Fabric measures panes from the origins JS lays them out at, so those must be the AppKit origins.
   resizes.clear();
   RNSidebarSplitViewComponent *placed=[[RNSidebarSplitViewComponent alloc]initWithFrame:NSMakeRect(0,0,1000,600)];
   NSWindow *fullSize=[[NSWindow alloc]initWithContentRect:NSMakeRect(0,0,1000,600) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable|NSWindowStyleMaskFullSizeContentView backing:NSBackingStoreBuffered defer:NO];
   fullSize.toolbar=[[NSToolbar alloc]initWithIdentifier:@"probe"];fullSize.toolbarStyle=NSWindowToolbarStyleUnified;fullSize.contentView=placed;
   [placed updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
   [placed updateProps:std::make_shared<SidebarSplitViewProps>() oldProps:placed->_props];
   RCTViewComponentView *placedSidebar=[RCTViewComponentView new],*placedContent=[RCTViewComponentView new];
   [placed mountChildComponentView:placedSidebar index:0];[placed mountChildComponentView:placedContent index:1];
   [placed layout];spin();
   const auto reported=resizes.back();
   NSView *placedSidebarContainer=[placed valueForKey:@"sidebarContainer"],*placedContentContainer=[placed valueForKey:@"contentContainer"];
   NSPoint sidebarOrigin=[placedSidebarContainer convertRect:placedSidebarContainer.bounds toView:placed].origin;
   NSPoint contentOrigin=[placedContentContainer convertRect:placedContentContainer.bounds toView:placed].origin;
   printf("Sidebar origin=(%.1f, %.1f) content origin=(%.1f, %.1f)\n",sidebarOrigin.x,sidebarOrigin.y,contentOrigin.x,contentOrigin.y);
   assert(fabs(reported.sidebarX-sidebarOrigin.x)<0.5 && fabs(reported.sidebarY-sidebarOrigin.y)<0.5);
   assert(fabs(reported.contentX-contentOrigin.x)<0.5 && fabs(reported.contentY-contentOrigin.y)<0.5);
   auto layOut=[&](RCTViewComponentView *pane,double x,double y,double width,double height){
     LayoutMetrics metrics{};metrics.frame=facebook::react::Rect{facebook::react::Point{(Float)x,(Float)y},facebook::react::Size{(Float)width,(Float)height}};
     [pane updateLayoutMetrics:metrics oldLayoutMetrics:EmptyLayoutMetrics];
     return [pane convertRect:pane.bounds toView:placed].origin;
   };
   NSPoint sidebarOnScreen=layOut(placedSidebar,reported.sidebarX,reported.sidebarY,reported.sidebarWidth,reported.sidebarHeight);
   NSPoint contentOnScreen=layOut(placedContent,reported.contentX,reported.contentY,reported.contentWidth,reported.contentHeight);
   assert(NSEqualPoints(sidebarOnScreen,sidebarOrigin) && NSEqualPoints(contentOnScreen,contentOrigin));
   // A commit still carrying the origin from before a divider move must not shift the pane sideways.
   NSPoint staleOnScreen=layOut(placedContent,reported.contentX-50,reported.contentY,reported.contentWidth,reported.contentHeight);
   assert(NSEqualPoints(staleOnScreen,contentOrigin));
   [placed layout];spin();
   assert(NSEqualPoints([placedContent convertRect:placedContent.bounds toView:placed].origin,contentOrigin));
   puts("PASS panes report their AppKit origins and stay there when Fabric applies current or stale origins");
 }
 {
   // A trailing inspector is AppKit's inspector item: its pane is positioned from the metrics, the prop collapses it
   // silently, and a native toggle is reported once.
   resizes.clear();inspectorChanges.clear();
   RNSidebarSplitViewComponent *iv=[[RNSidebarSplitViewComponent alloc]initWithFrame:NSMakeRect(0,0,1000,600)];
   NSWindow *iw=[[NSWindow alloc]initWithContentRect:NSMakeRect(0,0,1000,600) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];iw.contentView=iv;
   [iv updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
   auto ip=std::make_shared<SidebarSplitViewProps>();ip->hasInspector=true;ip->inspectorWidth=260;
   [iv updateProps:ip oldProps:iv->_props];
   RCTViewComponentView *iSidebar=[RCTViewComponentView new],*iContent=[RCTViewComponentView new],*iPane=[RCTViewComponentView new];
   [iv mountChildComponentView:iSidebar index:0];[iv mountChildComponentView:iContent index:1];[iv mountChildComponentView:iPane index:2];
   [iv layout];spin();
   NSSplitViewController *ic=[iv valueForKey:@"splitViewController"];
   NSSplitViewItem *inspectorItem=ic.splitViewItems.lastObject;
   assert(ic.splitViewItems.count==3 && inspectorItem.behavior==NSSplitViewItemBehaviorInspector && inspectorItem.canCollapse);
   auto r=resizes.back();
   printf("Inspector x=%.1f width=%.1f content x=%.1f width=%.1f\n",r.inspectorX,r.inspectorWidth,r.contentX,r.contentWidth);
   assert(r.isLayoutReady && fabs(r.inspectorWidth-260)<0.5 && fabs(r.inspectorX+r.inspectorWidth-1000)<0.5 && r.contentX+r.contentWidth<=r.inspectorX+0.5);
   assert(fabs(iPane.frame.size.width-260)<0.5 && !iPane.hidden);
   auto collapsedProps=std::make_shared<SidebarSplitViewProps>(*ip);collapsedProps->inspectorCollapsed=true;
   [iv updateProps:collapsedProps oldProps:ip];[iv layout];spin();
   assert(inspectorItem.collapsed && resizes.back().inspectorWidth==0 && iPane.hidden && inspectorChanges.empty());
   inspectorItem.collapsed=NO;spin();[iv layout];spin();
   assert(inspectorChanges==std::vector<bool>{false} && resizes.back().inspectorWidth>0);
   auto expandedEcho=std::make_shared<SidebarSplitViewProps>(*collapsedProps);expandedEcho->inspectorCollapsed=false;
   [iv updateProps:expandedEcho oldProps:collapsedProps];[iv layout];spin();
   assert(!inspectorItem.collapsed && inspectorChanges.size()==1);
   auto without=std::make_shared<SidebarSplitViewProps>(*expandedEcho);without->hasInspector=false;
   [iv unmountChildComponentView:iPane index:2];[iv updateProps:without oldProps:expandedEcho];[iv layout];spin();
   assert(ic.splitViewItems.count==2 && resizes.back().inspectorWidth==0);
   puts("PASS inspector item reports its metrics, collapses by prop silently and reports native toggles once");
   // Fabric can mount the children before the first props: the third child still ends up in the inspector pane.
   RNSidebarSplitViewComponent *ov=[[RNSidebarSplitViewComponent alloc]initWithFrame:NSMakeRect(0,0,1000,600)];
   NSWindow *ow=[[NSWindow alloc]initWithContentRect:NSMakeRect(0,0,1000,600) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];ow.contentView=ov;
   [ov updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
   RCTViewComponentView *oSidebar=[RCTViewComponentView new],*oContent=[RCTViewComponentView new],*oPane=[RCTViewComponentView new];
   [ov mountChildComponentView:oSidebar index:0];[ov mountChildComponentView:oContent index:1];[ov mountChildComponentView:oPane index:2];
   [ov updateProps:ip oldProps:ov->_props];[ov layout];spin();
   assert(oPane.superview==[ov valueForKey:@"inspectorHost"] && fabs(oPane.frame.size.width-260)<0.5 && !oPane.hidden);
   puts("PASS inspector mounted before its props lands in the inspector pane");
 }
 {
   RNSidebarSplitViewComponent *outer = [[RNSidebarSplitViewComponent alloc] initWithFrame:NSMakeRect(0, 0, 1200, 600)];
   NSWindow *nestedWindow = [[NSWindow alloc] initWithContentRect:outer.frame styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
   nestedWindow.contentView = outer;
   auto outerProps = std::make_shared<SidebarSplitViewProps>();
   [outer updateProps:outerProps oldProps:outer->_props];
   RNSidebarSplitViewComponent *inner = [RNSidebarSplitViewComponent new];
   [outer mountChildComponentView:inner index:1];
   auto initial = std::make_shared<SidebarSplitViewProps>();
   initial->sidebarWidth = 0;
   [inner updateProps:initial oldProps:inner->_props];
   [inner updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
   [outer layout]; [inner layout]; spin();

   NSSplitViewController *innerController = [inner valueForKey:@"splitViewController"];
   [innerController.splitView setPosition:250 ofDividerAtIndex:0];
   [inner layout]; spin();
   auto measured = resizes.back();
   assert(measured.sidebarWidth > 0);
   auto echo = std::make_shared<SidebarSplitViewProps>(*initial);
   echo->sidebarWidth = measured.sidebarWidth;
   size_t beforeEcho = resizes.size();
   [inner updateProps:echo oldProps:initial];
   spin();
   assert(resizes.size() == beforeEcho && "a measured width echoed through props must not reseed the divider");

   auto explicitWidth = std::make_shared<SidebarSplitViewProps>(*echo);
   explicitWidth->sidebarWidth = 290;
   __block BOOL appliedInTrackingLoop = NO;
   __block BOOL ranTrackingLoop = NO;
   [[NSRunLoop currentRunLoop] performInModes:@[NSEventTrackingRunLoopMode] block:^{
     [inner updateProps:explicitWidth oldProps:echo];
     ranTrackingLoop = YES;
     appliedInTrackingLoop = [[inner valueForKey:@"sidebarWidth"] doubleValue] == explicitWidth->sidebarWidth;
   }];
   [[NSRunLoop currentRunLoop] runMode:NSEventTrackingRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
   assert(ranTrackingLoop && !appliedInTrackingLoop && "a distinct width update must wait for the divider drag");
   spin();
   assert([[inner valueForKey:@"sidebarWidth"] doubleValue] == explicitWidth->sidebarWidth && "the pending width applies after tracking");
   auto laterWidth = std::make_shared<SidebarSplitViewProps>(*explicitWidth);
   laterWidth->sidebarWidth = 310;
   [inner updateProps:laterWidth oldProps:explicitWidth];
   assert([[inner valueForKey:@"sidebarWidth"] doubleValue] == explicitWidth->sidebarWidth && "a mounted width update must leave the Fabric transaction before applying");
   spin();
   assert([[inner valueForKey:@"sidebarWidth"] doubleValue] == laterWidth->sidebarWidth);
   auto pendingInspector = std::make_shared<SidebarSplitViewProps>(*laterWidth);
   pendingInspector->hasInspector = true;
   pendingInspector->inspectorWidth = 240;
   [inner updateProps:pendingInspector oldProps:laterWidth];
   [inner prepareForRecycle];
   spin();
   assert(innerController.splitViewItems.count == 2 && "recycling must discard pending native pane props");
   puts("PASS nested split resize echo and deferred width update");
 }
 {
   // One tinted glass behind the split replaces AppKit's sidebar item, keeps its collapse state, and recycling restores it.
   RNSidebarSplitViewComponent *gv=[[RNSidebarSplitViewComponent alloc]initWithFrame:NSMakeRect(0,0,1000,600)];
   NSWindow *gw=[[NSWindow alloc]initWithContentRect:NSMakeRect(0,0,1000,600) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];gw.contentView=gv;
   [gv updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
   auto base=std::make_shared<SidebarSplitViewProps>();[gv updateProps:base oldProps:gv->_props];
   RCTViewComponentView *gSidebar=[RCTViewComponentView new],*gContent=[RCTViewComponentView new];
   [gv mountChildComponentView:gSidebar index:0];[gv mountChildComponentView:gContent index:1];[gv layout];spin();
   NSSplitViewController *gc=[gv valueForKey:@"splitViewController"];
   assert(gc.splitViewItems[0].behavior==NSSplitViewItemBehaviorSidebar && ![gv valueForKey:@"sharedGlassView"]);
   auto shared=std::make_shared<SidebarSplitViewProps>(*base);shared->sharedGlassTintColor="#ffffff";shared->sharedGlassTintOpacity=0.4;shared->dividerColor="#ff0000";shared->dividerColorDark="#00ff00";
   [gv updateProps:shared oldProps:base];[gv layout];spin();
   assert(gc.splitViewItems.count==2 && gc.splitViewItems[0].behavior==NSSplitViewItemBehaviorDefault && gc.splitViewItems[0].canCollapse);
   assert([gv valueForKey:@"sharedGlassView"] && NSEqualRects([[gv valueForKey:@"sharedGlassView"] frame],gv.bounds));
   NSView *split=gc.splitView;NSColor *divider=[split valueForKey:@"customDividerColor"];
   __block NSColor *light,*dark;
   [[NSAppearance appearanceNamed:NSAppearanceNameAqua] performAsCurrentDrawingAppearance:^{light=[divider colorUsingColorSpace:NSColorSpace.sRGBColorSpace];}];
   [[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua] performAsCurrentDrawingAppearance:^{dark=[divider colorUsingColorSpace:NSColorSpace.sRGBColorSpace];}];
   assert(light.redComponent>0.9 && dark.greenComponent>0.9 && dark.redComponent<0.1);
   [gv prepareForRecycle];spin();
   assert(gc.splitViewItems[0].behavior==NSSplitViewItemBehaviorSidebar && ![gv valueForKey:@"sharedGlassView"] && ![split valueForKey:@"customDividerColor"]);
   puts("PASS shared glass and divider colors apply per appearance and recycle away");
 }
 {
   // With startupPending, the startup shell is told about the mount only once the app is ready.
   __block int mounts=0;
   id token=[NSNotificationCenter.defaultCenter addObserverForName:@"LegendSidebarSplitViewDidMount" object:nil queue:nil usingBlock:^(NSNotification *note){mounts++;}];
   RNSidebarSplitViewComponent *pv=[[RNSidebarSplitViewComponent alloc]initWithFrame:NSMakeRect(0,0,1000,600)];
   [pv updateEventEmitter:std::make_shared<SidebarSplitViewEventEmitter>()];
   auto pending=std::make_shared<SidebarSplitViewProps>();pending->startupPending=true;[pv updateProps:pending oldProps:pv->_props];
   RCTViewComponentView *pSidebar=[RCTViewComponentView new],*pContent=[RCTViewComponentView new];
   [pv mountChildComponentView:pSidebar index:0];[pv mountChildComponentView:pContent index:1];[pv layout];spin();
   assert(mounts==0);
   auto ready=std::make_shared<SidebarSplitViewProps>(*pending);ready->startupPending=false;
   [pv updateProps:ready oldProps:pending];spin();
   assert(mounts==1);
   [NSNotificationCenter.defaultCenter removeObserver:token];
   puts("PASS a pending split view keeps its startup shell until the app is ready");
 }
 puts("Full source AppKit component probe passed (generated event declarations; Fabric superclass shim)");
}}
