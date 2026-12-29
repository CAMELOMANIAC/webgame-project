import {
  formatRaidTime,
  type JournalActiveObjective,
  MAP_DISTRICTS,
  type ShortestPathTree,
} from "@webgame/types";
import { type ReactNode, useMemo } from "react";

import { QueryRecoverySheet } from "@/components/common/QueryRecoverySheet";
import * as styles from "@/routes/base/staging.css";
import { useJournal } from "@/utils/hooks/useJournal";
import { getLocalizedErrorMessage } from "@/utils/request";
import { useStagingEntryDetails } from "@/utils/stagingEntryDetails";
import { resolveStagingQuestAnnotations } from "@/utils/stagingQuestAnnotations";
import { STAT_LABELS } from "@/utils/uiCopy";

import { nodes as mapNodes } from "../../../../../packages/types/src/assets/map_graph.json";

/** 구역 외곽선 전체(약 x -108~1670, y -56~694)에 마커 여백을 더한 진입 지도 범위 */
const ENTRY_MAP_VIEWBOX = { x: -140, y: -90, width: 1850, height: 820 };

function entryMapPosition(point: { x: number; y: number }) {
  return {
    left: `${((point.x - ENTRY_MAP_VIEWBOX.x) / ENTRY_MAP_VIEWBOX.width) * 100}%`,
    top: `${((point.y - ENTRY_MAP_VIEWBOX.y) / ENTRY_MAP_VIEWBOX.height) * 100}%`,
  };
}

export interface StagingEntryStepProps {
  rulesPending: boolean;
  rulesUnavailable: boolean;
  rulesError: unknown;
  rulesFetching: boolean;
  onRetryRules: () => void;
  defaultStartNodeId: number;
  startNodeCandidates: readonly number[];
  extractionNodeId: number;
  effectiveStartNodeId: number;
  fatigue: number | undefined;
  entryDelayLabel?: string;
  /** 고른 구역 이름을 넣어 배치 버튼을 그린다. */
  renderDeployCta?: (districtName: string) => ReactNode;
  disabled: boolean;
  onSelectStartNodeId: (nodeId: number) => void;
  activeObjectivesOverride?: readonly JournalActiveObjective[];
  getTree?: (startId: number) => ShortestPathTree;
}

export default function StagingEntryStep({
  rulesPending,
  rulesUnavailable,
  rulesError,
  rulesFetching,
  onRetryRules,
  defaultStartNodeId,
  startNodeCandidates,
  extractionNodeId,
  effectiveStartNodeId,
  fatigue,
  entryDelayLabel,
  renderDeployCta,
  disabled,
  onSelectStartNodeId,
  activeObjectivesOverride,
  getTree,
}: StagingEntryStepProps) {
  const journalQuery = useJournal();
  const activeObjectives =
    activeObjectivesOverride ?? journalQuery.data?.activeObjectives;
  const extractionNode = mapNodes[extractionNodeId];

  const entryDetails = useStagingEntryDetails({
    startNodeCandidates,
    extractionNodeId,
    fatigue,
    getTree,
  });

  const questAnnotations = useMemo(
    () =>
      resolveStagingQuestAnnotations({
        entryDetails,
        activeObjectives,
        fatigue,
        getTree,
      }),
    [entryDetails, activeObjectives, fatigue, getTree],
  );

  const selectedEntry = entryDetails.find(
    (entry) => entry.nodeId === effectiveStartNodeId,
  );
  const selectedPathPoints = useMemo(
    () =>
      (selectedEntry?.path ?? [])
        .map((id) => mapNodes[id])
        .filter((node) => node !== undefined)
        .map((node) => `${node.x},${node.y}`)
        .join(" "),
    [selectedEntry],
  );

  return (
    <div className={styles.contentArea}>
      {rulesPending && !rulesUnavailable && (
        <p>진입 지점을 불러오는 중입니다.</p>
      )}
      {rulesUnavailable && (
        <div className={styles.floatingCtaContainer}>
          <QueryRecoverySheet
            title="진입 지점 정보를 불러오지 못했습니다"
            description={
              rulesError ? getLocalizedErrorMessage(rulesError) : undefined
            }
            isRetrying={rulesFetching}
            onRetry={onRetryRules}
            trigger={{
              label: "진입 지점 다시 불러오기",
              className: styles.floatingCtaButton,
            }}
          />
        </div>
      )}
      <div className={styles.entryMinimapWrap}>
        <svg
          viewBox={`${ENTRY_MAP_VIEWBOX.x} ${ENTRY_MAP_VIEWBOX.y} ${ENTRY_MAP_VIEWBOX.width} ${ENTRY_MAP_VIEWBOX.height}`}
          className={styles.entryMinimapSvg}
          role="img"
          aria-label="진입 지점 및 중앙 탈출구 미니맵"
        >
          {MAP_DISTRICTS.map((district) => (
            <polygon
              key={district.id}
              className={styles.entryMinimapDistrict}
              points={district.hull.map((pt) => `${pt.x},${pt.y}`).join(" ")}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {selectedPathPoints && (
            <polyline
              className={styles.entryMinimapRoute}
              points={selectedPathPoints}
              vectorEffect="non-scaling-stroke"
            />
          )}
          {questAnnotations.questNodes.map((marker) => (
            <circle
              key={`quest-node-${marker.targetNodeId}`}
              cx={marker.node.x}
              cy={marker.node.y}
              r={22}
              className={styles.entryMinimapQuestNode}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {entryDelayLabel && (
          <span className={styles.entryDelay}>
            투입 지연{" "}
            <strong className={styles.entryDelayValue}>
              +{entryDelayLabel}
            </strong>
          </span>
        )}
        {extractionNode && (
          <span
            className={styles.entryMinimapExtraction}
            style={entryMapPosition(extractionNode)}
          >
            탈출구
          </span>
        )}
        {questAnnotations.questNodes.map((marker) => {
          const leftPct =
            ((marker.node.x - ENTRY_MAP_VIEWBOX.x) / ENTRY_MAP_VIEWBOX.width) *
            100;
          const topPct =
            ((marker.node.y - ENTRY_MAP_VIEWBOX.y) / ENTRY_MAP_VIEWBOX.height) *
            100;
          const translateX =
            leftPct < 20 ? "0%" : leftPct > 80 ? "-100%" : "-50%";
          const translateY = topPct < 20 ? "10px" : "calc(-100% - 8px)";
          return (
            <span
              key={`quest-chip-${marker.targetNodeId}`}
              className={styles.entryMinimapQuestChip}
              style={{
                left: `${Math.min(96, Math.max(4, leftPct))}%`,
                top: `${Math.min(94, Math.max(6, topPct))}%`,
                transform: `translate(${translateX}, ${translateY})`,
              }}
              title={marker.objectives
                .map((obj) => `${obj.title} (${obj.targetLabel})`)
                .join(", ")}
              aria-label={`활성 임무 목표: ${marker.targetLabel}`}
            >
              임무 · {marker.targetLabel}
            </span>
          );
        })}
        {entryDetails.map(({ nodeId, node }, entryIndex) => {
          if (!node) return null;
          return (
            <button
              key={nodeId}
              type="button"
              tabIndex={-1}
              disabled={disabled}
              className={styles.entryMinimapMarker({
                selected: effectiveStartNodeId === nodeId,
              })}
              style={entryMapPosition(node)}
              onClick={() => onSelectStartNodeId(nodeId)}
            >
              {String(entryIndex + 1).padStart(2, "0")}
            </button>
          );
        })}
      </div>

      <div
        className={styles.entryGrid}
        role="radiogroup"
        aria-label="진입 지점 선택"
      >
        {entryDetails.map(
          (
            { nodeId, districtName, travelMinutes, fatigueCost, materialNames },
            entryIndex,
          ) => {
            const isSelected = effectiveStartNodeId === nodeId;
            const entryIndexCode = String(entryIndex + 1).padStart(2, "0");
            const matchedQuests =
              questAnnotations.matchedByEntryNodeId.get(nodeId) ?? [];
            return (
              <button
                key={nodeId}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled}
                className={styles.entryCard({
                  selected: isSelected,
                })}
                onClick={() => onSelectStartNodeId(nodeId)}
              >
                <div className={styles.entryHeader}>
                  <div className={styles.entryTitleGroup}>
                    <span className={styles.entryCode}>{entryIndexCode}</span>
                    <span className={styles.entryName}>
                      {districtName} 진입점
                    </span>
                  </div>
                  <div className={styles.entryBadges}>
                    {matchedQuests.length > 0 && (
                      <span className={styles.entryQuestBadge}>
                        임무 목표
                        {matchedQuests.length > 1
                          ? ` · ${matchedQuests.length}`
                          : ""}
                      </span>
                    )}
                    {nodeId === defaultStartNodeId && (
                      <span className={styles.entryBadge}>기본 진입</span>
                    )}
                  </div>
                </div>
                <span className={styles.entryMeta}>
                  탈출구까지 +{formatRaidTime(travelMinutes)} · -{fatigueCost}{" "}
                  {STAT_LABELS.fatigue}
                </span>
                {materialNames.length > 0 && (
                  <span className={styles.entryMaterials}>
                    주요 재료: {materialNames.join(" · ")}
                  </span>
                )}
                {matchedQuests.length > 0 && (
                  <div className={styles.entryQuestList}>
                    {matchedQuests.map((quest) => (
                      <div
                        key={quest.questId}
                        className={styles.entryQuestItem}
                      >
                        <span className={styles.entryQuestTitle}>
                          임무: {quest.title} · {quest.targetLabel}
                        </span>
                        {quest.travelMinutesToTarget !== null && (
                          <span className={styles.entryQuestTime}>
                            +{formatRaidTime(quest.travelMinutesToTarget)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </button>
            );
          },
        )}
      </div>
      {!rulesUnavailable &&
        selectedEntry &&
        renderDeployCta?.(selectedEntry.districtName)}
    </div>
  );
}
