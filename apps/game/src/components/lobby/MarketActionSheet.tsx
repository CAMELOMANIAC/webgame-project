import {
  type MarketAuctionListing,
  type MarketStashEntry,
  STAT_LABELS,
} from "@webgame/types";
import { useEffect, useId, useRef, useState } from "react";
import { RiCloseLine } from "react-icons/ri";

import { formatRemainingTime } from "@/utils/marketClock";
import {
  canBuyoutListing,
  getBidSheetValidation,
  resolveBuyoutBalance,
} from "@/utils/marketListing";
import { useSharedSecondClock } from "@/utils/sharedClock";

import * as styles from "./MarketActionSheet.css";

export type MarketActionSheetPayload =
  | {
      kind: "BID";
      listing: MarketAuctionListing;
      isRebid: boolean;
    }
  | {
      kind: "SELL";
      item: MarketStashEntry;
    };

export function AuctionCountdown({
  endsAt,
  serverClockOffsetMs,
}: {
  endsAt: string;
  serverClockOffsetMs: number;
}) {
  const endsAtMs = Date.parse(endsAt);
  const isActive =
    Number.isFinite(endsAtMs) && endsAtMs > Date.now() + serverClockOffsetMs;
  const nowMs = useSharedSecondClock(isActive);

  return <>{formatRemainingTime(endsAt, nowMs + serverClockOffsetMs)}</>;
}

interface MarketActionSheetProps {
  payload: MarketActionSheetPayload | null;
  credits: number;
  serverClockOffsetMs: number;
  isPending: boolean;
  onClose: () => void;
  onSubmitBid: (listing: MarketAuctionListing, amount: number) => void;
  onBuyout: (listing: MarketAuctionListing) => void;
  onCreateListing: (
    weaponMasterId: string,
    quantity: number,
    startingBid: number,
    buyoutPrice?: number | null,
  ) => void;
  onInstantSell: (weaponMasterId: string, quantity: number) => void;
}

type BuySheetMode = "BUYOUT" | "BID";
type SellSheetMode = "LIST" | "INSTANT_SELL";

export default function MarketActionSheet({
  payload,
  credits,
  serverClockOffsetMs,
  isPending,
  onClose,
  onSubmitBid,
  onBuyout,
  onCreateListing,
  onInstantSell,
}: MarketActionSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isPendingRef = useRef(isPending);
  isPendingRef.current = isPending;
  const titleId = useId();
  const bidInputId = useId();
  const startBidInputId = useId();
  const buyoutInputId = useId();

  const targetKey =
    payload === null
      ? null
      : payload.kind === "BID"
        ? `BID:${payload.listing.id}:${payload.isRebid ? "1" : "0"}`
        : `SELL:${payload.item.weaponMasterId}`;

  const [buyMode, setBuyMode] = useState<BuySheetMode>("BUYOUT");
  const [bidInput, setBidInput] = useState("");
  const [hasCustomBid, setHasCustomBid] = useState(false);

  const [sellMode, setSellMode] = useState<SellSheetMode>("LIST");
  const [sellQty, setSellQty] = useState(1);
  const [startBidInput, setStartBidInput] = useState("");
  const [buyoutInput, setBuyoutInput] = useState("");
  const [hasCustomStartBid, setHasCustomStartBid] = useState(false);
  const [isInstantSellArmed, setIsInstantSellArmed] = useState(false);

  const closedByAttrs = {
    closedby: isPending ? "none" : "any",
  } as React.DialogHTMLAttributes<HTMLDialogElement>;

  const bidMinNext = payload?.kind === "BID" ? payload.listing.minNextBid : 0;
  const sellMaxQty = payload?.kind === "SELL" ? payload.item.quantity : 1;
  const sellUnitAutoBuy =
    payload?.kind === "SELL" ? payload.item.npcAutoBuyUnitPrice : 0;

  // 대상 전환 시 입력 상태 초기화
  useEffect(() => {
    if (!payload) return;
    if (payload.kind === "BID") {
      setBuyMode(payload.isRebid ? "BID" : "BUYOUT");
      setBidInput(String(payload.listing.minNextBid));
      setHasCustomBid(false);
    } else {
      setSellMode("LIST");
      setSellQty(1);
      setStartBidInput(String(payload.item.npcAutoBuyUnitPrice));
      setBuyoutInput("");
      setHasCustomStartBid(false);
      setIsInstantSellArmed(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  // 폴링으로 최소 입찰가 갱신 시 사용자가 직접 수정하지 않았으면 자동 동기화
  useEffect(() => {
    if (payload?.kind !== "BID" || hasCustomBid) return;
    setBidInput(String(bidMinNext));
  }, [payload?.kind, bidMinNext, hasCustomBid]);

  // 폴링/무효화로 창고 보유 수량 변동 시 선택 수량과 기본 시작가 동기화
  useEffect(() => {
    if (payload?.kind !== "SELL") return;
    setSellQty((prev) => {
      const clamped = Math.max(1, Math.min(prev, Math.max(1, sellMaxQty)));
      if (!hasCustomStartBid) {
        setStartBidInput(String(sellUnitAutoBuy * clamped));
      }
      return clamped;
    });
  }, [payload?.kind, sellMaxQty, sellUnitAutoBuy, hasCustomStartBid]);

  // 네이티브 <dialog> 열기/닫기 제어
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (payload) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }

    if (dialog.open) {
      dialog.close();
    }
  }, [payload]);

  // closedby 미지원 브라우저 배경 클릭 닫기 폴백
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      if (isPendingRef.current) {
        pressedOutside = false;
        return;
      }
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (!isPendingRef.current && pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  const handleNativeClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = "";
    }
    if (isPendingRef.current) {
      if (payload && dialogRef.current && !dialogRef.current.open) {
        dialogRef.current.showModal();
      }
      return;
    }
    onClose();
  };

  const requestClose = () => {
    if (isPending) return;
    dialogRef.current?.close();
  };

  const renderBidBody = (listing: MarketAuctionListing, isRebid: boolean) => {
    const parsedBid = Number.parseInt(bidInput, 10);
    const validation = getBidSheetValidation(
      parsedBid,
      listing.minNextBid,
      credits,
      isRebid,
    );
    const remainingBalance = Number.isFinite(parsedBid)
      ? credits - parsedBid
      : credits;

    const stepBid = (delta: number) => {
      const base =
        Number.isFinite(parsedBid) && parsedBid > 0
          ? parsedBid
          : listing.minNextBid;
      setBidInput(String(Math.max(listing.minNextBid, base + delta)));
      setHasCustomBid(true);
    };

    const canBuyout = canBuyoutListing(listing);
    const canBid = !listing.isHighestBidder;
    const isBuyout = canBuyout && (buyMode === "BUYOUT" || !canBid);
    const buyoutPrice = listing.buyoutPrice ?? 0;
    const buyoutBalance = resolveBuyoutBalance(listing, credits);

    return (
      <div className={styles.content}>
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {listing.name}
            {listing.quantity > 1 && ` ×${listing.quantity}`}
          </h2>
          <button
            type="button"
            className={styles.closeIconBtn}
            aria-label="닫기"
            disabled={isPending}
            onClick={requestClose}
          >
            <RiCloseLine aria-hidden="true" />
          </button>
        </div>

        {canBuyout && canBid && (
          <div className={styles.modeSwitchRow} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={isBuyout}
              className={styles.modeSwitchBtn({ active: isBuyout })}
              disabled={isPending}
              onClick={() => setBuyMode("BUYOUT")}
            >
              즉시 구매
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isBuyout}
              className={styles.modeSwitchBtn({ active: !isBuyout })}
              disabled={isPending}
              onClick={() => setBuyMode("BID")}
            >
              {isRebid ? "재입찰" : "입찰"}
            </button>
          </div>
        )}

        {isBuyout ? (
          <>
            <div className={styles.summaryCard}>
              <div className={styles.summaryCol}>
                <span className={styles.summaryLabel}>즉시 구매가</span>
                <span className={styles.summaryValue}>
                  {buyoutPrice.toLocaleString()} CR
                </span>
                <span className={styles.summarySub}>
                  바로 창고로 들어옵니다
                </span>
              </div>
              <div className={styles.summaryColRight}>
                <span className={styles.summaryLabel}>구매 후 잔액</span>
                <span className={styles.summaryValue}>
                  {buyoutBalance.remaining.toLocaleString()} CR
                </span>
                <span className={styles.summarySub}>
                  {buyoutBalance.refund > 0
                    ? `입찰금 ${buyoutBalance.refund.toLocaleString()} CR 환불 포함`
                    : `보유 ${credits.toLocaleString()} CR`}
                </span>
              </div>
            </div>

            <div className={styles.actionsStack}>
              <button
                type="button"
                className={styles.primaryCta}
                disabled={isPending || buyoutBalance.remaining < 0}
                onClick={() => onBuyout(listing)}
                aria-label={`${listing.name} 즉시 구매 ${buyoutPrice.toLocaleString()} CR`}
              >
                {buyoutBalance.remaining < 0
                  ? "크레딧 부족"
                  : `즉시 구매 (${buyoutPrice.toLocaleString()} CR)`}
              </button>
              <button
                type="button"
                className={styles.secondaryCta}
                disabled={isPending}
                onClick={requestClose}
              >
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.summaryCard}>
              <div className={styles.summaryCol}>
                <span className={styles.summaryLabel}>
                  {listing.currentBid !== null ? "현재 입찰가" : "시작가"}
                </span>
                <span className={styles.summaryValue}>
                  {(listing.currentBid ?? listing.startingBid).toLocaleString()}{" "}
                  CR
                </span>
                <span className={styles.summarySub}>
                  최소 입찰 {listing.minNextBid.toLocaleString()} CR
                </span>
              </div>
              <div className={styles.summaryColRight}>
                <span className={styles.summaryLabel}>남은 시간</span>
                <span className={styles.summaryValue}>
                  <AuctionCountdown
                    endsAt={listing.endsAt}
                    serverClockOffsetMs={serverClockOffsetMs}
                  />
                </span>
                <span className={styles.summarySub}>
                  입찰 {listing.bidCount}건
                </span>
              </div>
            </div>

            <div className={styles.fieldSection}>
              <div className={styles.bidInputRow}>
                <button
                  type="button"
                  className={styles.quickStepBtn}
                  disabled={isPending || !(parsedBid > listing.minNextBid)}
                  onClick={() => stepBid(-10)}
                  aria-label="10 CR 감액"
                >
                  -10
                </button>
                <div className={styles.inputUnitWrap}>
                  <input
                    id={bidInputId}
                    type="number"
                    inputMode="numeric"
                    min={listing.minNextBid}
                    className={
                      validation.invalid
                        ? `${styles.numberInput} ${styles.numberInputInvalid}`
                        : styles.numberInput
                    }
                    aria-invalid={validation.invalid}
                    aria-label={`${listing.name} ${isRebid ? "재입찰가" : "입찰가"}`}
                    value={bidInput}
                    onChange={(event) => {
                      setBidInput(event.target.value);
                      setHasCustomBid(true);
                    }}
                  />
                  <span className={styles.inputUnitSuffix} aria-hidden="true">
                    CR
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.quickStepBtn}
                  disabled={isPending}
                  onClick={() => stepBid(10)}
                  aria-label="10 CR 증액"
                >
                  +10
                </button>
                <button
                  type="button"
                  className={styles.quickStepBtn}
                  disabled={isPending}
                  onClick={() => stepBid(50)}
                  aria-label="50 CR 증액"
                >
                  +50
                </button>
              </div>
              <div className={styles.balanceRow}>
                <span
                  className={styles.balanceText({
                    negative: remainingBalance < 0,
                  })}
                >
                  입찰 후 잔액 {remainingBalance.toLocaleString()} CR
                </span>
              </div>
            </div>

            <div className={styles.actionsStack}>
              <button
                type="button"
                className={styles.primaryCta}
                disabled={isPending || validation.invalid}
                onClick={() => onSubmitBid(listing, parsedBid)}
                aria-label={`${listing.name} ${isRebid ? "재입찰" : "입찰"}`}
              >
                {validation.label}
              </button>
              <button
                type="button"
                className={styles.secondaryCta}
                disabled={isPending}
                onClick={requestClose}
              >
                닫기
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderSellBody = (item: MarketStashEntry) => {
    const qty = Math.max(1, Math.min(sellQty, Math.max(1, item.quantity)));
    const parsedStartBid = Number.parseInt(startBidInput, 10);
    const isStartBidValid =
      Number.isFinite(parsedStartBid) && parsedStartBid >= 1;
    const parsedBuyout =
      buyoutInput.trim() === "" ? null : Number.parseInt(buyoutInput, 10);
    const isBuyoutInvalid =
      parsedBuyout !== null &&
      (!Number.isFinite(parsedBuyout) ||
        parsedBuyout < (isStartBidValid ? parsedStartBid : 1));
    const instantGain = item.instantSellPrice * qty;

    const updateQty = (next: number) => {
      const clamped = Math.max(1, Math.min(next, Math.max(1, item.quantity)));
      setSellQty(clamped);
      setIsInstantSellArmed(false);
      if (!hasCustomStartBid) {
        setStartBidInput(String(item.npcAutoBuyUnitPrice * clamped));
      }
    };

    return (
      <div className={styles.content}>
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {item.name} 거래
          </h2>
          <button
            type="button"
            className={styles.closeIconBtn}
            aria-label="닫기"
            disabled={isPending}
            onClick={requestClose}
          >
            <RiCloseLine aria-hidden="true" />
          </button>
        </div>

        <div className={styles.modeSwitchRow} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={sellMode === "LIST"}
            className={styles.modeSwitchBtn({ active: sellMode === "LIST" })}
            disabled={isPending}
            onClick={() => {
              setSellMode("LIST");
              setIsInstantSellArmed(false);
            }}
          >
            경매 등록
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sellMode === "INSTANT_SELL"}
            className={styles.modeSwitchBtn({
              active: sellMode === "INSTANT_SELL",
            })}
            disabled={isPending}
            onClick={() => {
              setSellMode("INSTANT_SELL");
              setIsInstantSellArmed(false);
            }}
          >
            즉시 매각
          </button>
        </div>

        <div className={styles.summaryCard}>
          <div className={styles.summaryCol}>
            <span className={styles.summaryLabel}>창고 보유</span>
            <span className={styles.summaryValue}>{item.quantity}개</span>
          </div>
          <div className={styles.summaryColRight}>
            <span className={styles.summaryLabel}>
              {sellMode === "LIST" ? "기준가" : "개당 즉시 매각"}
            </span>
            <span className={styles.summaryValue}>
              {(sellMode === "LIST"
                ? item.value
                : item.instantSellPrice
              ).toLocaleString()}{" "}
              CR
            </span>
          </div>
        </div>

        <div className={styles.fieldRow}>
          <span className={styles.fieldLabel}>{STAT_LABELS.quantity}</span>
          <div className={styles.qtyStepper}>
            <button
              type="button"
              className={styles.qtyBtn}
              disabled={isPending || qty <= 1}
              onClick={() => updateQty(qty - 1)}
              aria-label={`${item.name} 수량 감소`}
            >
              -
            </button>
            <span className={styles.qtyDisplay}>{qty}</span>
            <button
              type="button"
              className={styles.qtyBtn}
              disabled={isPending || qty >= item.quantity}
              onClick={() => updateQty(qty + 1)}
              aria-label={`${item.name} 수량 증가`}
            >
              +
            </button>
            <button
              type="button"
              className={styles.maxQtyBtn}
              disabled={isPending || qty >= item.quantity}
              onClick={() => updateQty(item.quantity)}
              aria-label={`${item.name} 최대 수량 선택`}
            >
              MAX
            </button>
          </div>
        </div>

        {sellMode === "LIST" ? (
          <>
            <div className={styles.fieldSection}>
              <label htmlFor={startBidInputId} className={styles.fieldLabel}>
                경매 시작가
              </label>
              <div className={styles.inputUnitWrap}>
                <input
                  id={startBidInputId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  className={
                    !isStartBidValid
                      ? `${styles.numberInput} ${styles.numberInputInvalid}`
                      : styles.numberInput
                  }
                  aria-invalid={!isStartBidValid}
                  aria-label={`${item.name} 경매 시작가`}
                  value={startBidInput}
                  onChange={(event) => {
                    setStartBidInput(event.target.value);
                    setHasCustomStartBid(true);
                  }}
                />
                <span className={styles.inputUnitSuffix} aria-hidden="true">
                  CR
                </span>
              </div>
            </div>

            <div className={styles.fieldSection}>
              <label htmlFor={buyoutInputId} className={styles.fieldLabel}>
                즉시 구매가 (선택)
              </label>
              <div className={styles.inputUnitWrap}>
                <input
                  id={buyoutInputId}
                  type="number"
                  inputMode="numeric"
                  min={isStartBidValid ? parsedStartBid : 1}
                  placeholder="미설정"
                  className={
                    isBuyoutInvalid
                      ? `${styles.numberInput} ${styles.numberInputInvalid}`
                      : styles.numberInput
                  }
                  aria-invalid={isBuyoutInvalid}
                  aria-label={`${item.name} 즉시 구매가`}
                  value={buyoutInput}
                  onChange={(event) => setBuyoutInput(event.target.value)}
                />
                <span className={styles.inputUnitSuffix} aria-hidden="true">
                  CR
                </span>
              </div>
            </div>

            <div className={styles.actionsStack}>
              <button
                type="button"
                className={styles.primaryCta}
                disabled={isPending || !isStartBidValid || isBuyoutInvalid}
                onClick={() =>
                  onCreateListing(
                    item.weaponMasterId,
                    qty,
                    parsedStartBid,
                    parsedBuyout,
                  )
                }
                aria-label={`${item.name} 경매 등록`}
              >
                {!isStartBidValid
                  ? "최소 1 CR"
                  : isBuyoutInvalid
                    ? "즉구가는 시작가 이상"
                    : `${parsedStartBid.toLocaleString()} CR 경매 등록`}
              </button>
              <button
                type="button"
                className={styles.secondaryCta}
                disabled={isPending}
                onClick={requestClose}
              >
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.payoutRow}>
              <span className={styles.fieldLabel}>총 매각 금액</span>
              <span className={styles.payoutValue}>
                +{instantGain.toLocaleString()} CR
              </span>
            </div>

            <div className={styles.actionsStack}>
              {isInstantSellArmed ? (
                <>
                  <button
                    key="confirm-instant-sell"
                    type="button"
                    className={styles.dangerCta}
                    disabled={isPending}
                    onClick={() => onInstantSell(item.weaponMasterId, qty)}
                    aria-label={`${item.name} ${qty}개 즉시 매각 확인 (+${instantGain.toLocaleString()} CR)`}
                  >
                    매각 확인 (+{instantGain.toLocaleString()} CR)
                  </button>
                  <button
                    key="cancel-instant-sell"
                    type="button"
                    className={styles.secondaryCta}
                    disabled={isPending}
                    onClick={() => setIsInstantSellArmed(false)}
                    aria-label={`${item.name} 즉시 매각 취소`}
                  >
                    취소
                  </button>
                </>
              ) : (
                <>
                  <button
                    key="arm-instant-sell"
                    type="button"
                    className={styles.primaryCta}
                    disabled={isPending}
                    onClick={() => setIsInstantSellArmed(true)}
                    aria-label={`${item.name} 즉시 매각 준비 (+${instantGain.toLocaleString()} CR)`}
                  >
                    즉시 매각 (+{instantGain.toLocaleString()} CR)
                  </button>
                  <button
                    key="close-instant-sell"
                    type="button"
                    className={styles.secondaryCta}
                    disabled={isPending}
                    onClick={requestClose}
                  >
                    닫기
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={styles.dialog}
      onCancel={(e) => {
        if (isPendingRef.current) {
          e.preventDefault();
        }
      }}
      onClose={handleNativeClose}
      {...closedByAttrs}
    >
      {payload?.kind === "BID"
        ? renderBidBody(payload.listing, payload.isRebid)
        : payload?.kind === "SELL"
          ? renderSellBody(payload.item)
          : null}
    </dialog>
  );
}
