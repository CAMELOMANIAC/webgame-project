import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  bindWebGLContextEvents,
  createSafeWebGLRenderer,
  disposeWebGLRenderer,
} from "./webglRenderer.ts";

describe("createSafeWebGLRenderer", () => {
  test("WebGL 미지원 환경이면 unsupported 오류 상태를 반환한다", () => {
    const result = createSafeWebGLRenderer(
      { antialias: true },
      { checkSupport: () => false },
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.fault.reason, "unsupported");
    }
  });

  test("WebGLRenderer 생성자가 예외를 던지면 init-failed 오류 상태를 반환한다", () => {
    const result = createSafeWebGLRenderer(
      { antialias: true },
      {
        checkSupport: () => true,
        createRenderer: () => {
          throw new Error("Error creating WebGL context");
        },
      },
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.fault.reason, "init-failed");
      assert.equal(result.fault.message, "Error creating WebGL context");
    }
  });

  test("WebGL 미지원 메시지 예외는 unsupported로 분류한다", () => {
    const result = createSafeWebGLRenderer(
      { antialias: true },
      {
        checkSupport: () => true,
        createRenderer: () => {
          throw new Error("WebGL is not supported on this device");
        },
      },
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.fault.reason, "unsupported");
    }
  });

  test("정상 생성 시 렌더러 인스턴스를 반환한다", () => {
    const fakeRenderer = {
      getContext: () => ({}),
      dispose: () => {},
      forceContextLoss: () => {},
    };

    const result = createSafeWebGLRenderer(
      { antialias: true },
      {
        checkSupport: () => true,
        createRenderer: () => fakeRenderer,
      },
    );

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.renderer, fakeRenderer);
    }
  });
});

describe("bindWebGLContextEvents", () => {
  test("webglcontextlost에서 preventDefault를 호출하고 lost/restored 콜백을 연결한다", () => {
    const target = new EventTarget();
    let lostCount = 0;
    let restoredCount = 0;

    const unbind = bindWebGLContextEvents(target, {
      onContextLost: () => {
        lostCount += 1;
      },
      onContextRestored: () => {
        restoredCount += 1;
      },
    });

    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    target.dispatchEvent(lostEvent);
    assert.equal(lostEvent.defaultPrevented, true);
    assert.equal(lostCount, 1);

    const restoredEvent = new Event("webglcontextrestored");
    target.dispatchEvent(restoredEvent);
    assert.equal(restoredCount, 1);

    unbind();

    const lostAfterUnbind = new Event("webglcontextlost", { cancelable: true });
    target.dispatchEvent(lostAfterUnbind);
    assert.equal(lostAfterUnbind.defaultPrevented, false);
    assert.equal(lostCount, 1);
  });
});

describe("disposeWebGLRenderer", () => {
  test("dispose와 forceContextLoss를 호출하고 호스트에서 캔버스를 제거한다", () => {
    let disposed = false;
    let forcedLoss = false;
    let removedChild = null;

    const host = {
      removeChild: (child) => {
        removedChild = child;
        return child;
      },
    };
    const domElement = { parentNode: host };

    disposeWebGLRenderer(
      {
        dispose: () => {
          disposed = true;
        },
        forceContextLoss: () => {
          forcedLoss = true;
        },
        domElement,
      },
      host,
    );

    assert.equal(disposed, true);
    assert.equal(forcedLoss, true);
    assert.equal(removedChild, domElement);
  });
});
