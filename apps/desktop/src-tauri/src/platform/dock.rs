//! macOS Dock: Dock Quit (`terminate:`). Call on the main thread.

use std::sync::OnceLock;

use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyObject, Sel};
use objc2::{class, msg_send, sel};

/// The answer to `applicationShouldTerminate:`. `Later` keeps the app running until the process ends itself.
pub enum Reply {
    Cancel = 0,
    Now = 1,
    Later = 2,
}

static SHOULD_TERMINATE: OnceLock<Box<dyn Fn() -> Reply + Send + Sync>> = OnceLock::new();

unsafe extern "C" fn should_terminate(_this: *mut AnyObject, _sel: Sel, _app: *mut AnyObject) -> usize {
    SHOULD_TERMINATE.get().map_or(Reply::Now, |f| f()) as usize
}

/// Routes `NSApp terminate:` (Dock Quit, logout) through `decide` by adding
/// `applicationShouldTerminate:` to tao's app delegate, which does not implement it. Call once,
/// on the main thread, after the event loop is built.
pub fn on_should_terminate(decide: impl Fn() -> Reply + Send + Sync + 'static) {
    if SHOULD_TERMINATE.set(Box::new(decide)).is_err() {
        return;
    }
    // SAFETY: main thread; the delegate and its class live for the process lifetime; the type
    // encoding `Q@:@` (NSUInteger return) matches `should_terminate`'s signature.
    unsafe {
        let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        if app.is_null() {
            return;
        }
        let delegate: *mut AnyObject = msg_send![app, delegate];
        if delegate.is_null() {
            return;
        }
        let imp: unsafe extern "C" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize = should_terminate;
        class_addMethod(
            std::ptr::from_ref((*delegate).class()).cast_mut().cast(),
            sel!(applicationShouldTerminate:),
            std::mem::transmute::<
                unsafe extern "C" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize,
                unsafe extern "C-unwind" fn(),
            >(imp),
            c"Q@:@".as_ptr(),
        );
    }
}
