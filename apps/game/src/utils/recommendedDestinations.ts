import type {
  BuildingCategory,
  BuildingEventDefinition,
  MapBuilding,
  NormalBuildingImageKey,
} from "@webgame/types";

import apartmentImg from "@/assets/buildings/apartment.jpg";
import commercialImg from "@/assets/buildings/commercial.jpg";
import commercialStreetImg from "@/assets/buildings/commercial_street.jpg";
import culturalImg from "@/assets/buildings/cultural.jpg";
import factoryImg from "@/assets/buildings/factory.jpg";
import infraImg from "@/assets/buildings/infra.jpg";
import labBuildingImg from "@/assets/buildings/lab_building.jpg";
import logisticsImg from "@/assets/buildings/logistics.jpg";
import luxuryHouseImg from "@/assets/buildings/luxury_house.jpg";
import medicalImg from "@/assets/buildings/medical.jpg";
import officeBuildingImg from "@/assets/buildings/office_building.jpg";
import publicImg from "@/assets/buildings/public.jpg";
import utilityFacilityImg from "@/assets/buildings/utility_facility.jpg";
import villaImg from "@/assets/buildings/villa.jpg";
import warehouseImg from "@/assets/buildings/warehouse.jpg";

import { getBuildingCenter } from "./getBuildingCenter";
import { useMapBuildings } from "./mapGeometryLoader";
import { EMPTY_MAP_BUILDINGS } from "./mapGeometryStore";

export type RecommendedDestinationCategory =
  | "MISSION"
  | "EXTRACTION"
  | "LANDMARK"
  | "DISTRICT";

export interface RecommendedDestination {
  id: string;
  nodeId: number;
  buildingId?: number;
  name: string;
  category: RecommendedDestinationCategory;
  buildingCategory?: BuildingCategory;
  subtitle?: string;
}

export type LandmarkBuilding = MapBuilding & {
  name: string;
  category: BuildingCategory;
};

export interface BuildingDestinationIndex {
  allBuildingsById: ReadonlyMap<number, MapBuilding>;
  landmarkBuildingByRoadNode: ReadonlyMap<number, LandmarkBuilding>;
  landmarkBuildingById: ReadonlyMap<
    number,
    {
      building: LandmarkBuilding;
      center: { x: number; y: number };
    }
  >;
  staticRecommendedDestinations: readonly RecommendedDestination[];
}

export { BUILDING_CATEGORY_LABELS } from "./buildingCategoryLabels";

export const BUILDING_CATEGORY_IMAGES: Record<BuildingCategory, string> = {
  COMMERCIAL: commercialImg,
  PUBLIC: publicImg,
  MEDICAL: medicalImg,
  LOGISTICS: logisticsImg,
  INFRA: infraImg,
  CULTURAL: culturalImg,
};

export const NORMAL_BUILDING_IMAGES: Record<NormalBuildingImageKey, string> = {
  apartment: apartmentImg,
  villa: villaImg,
  luxury_house: luxuryHouseImg,
  commercial_street: commercialStreetImg,
  office_building: officeBuildingImg,
  factory: factoryImg,
  warehouse: warehouseImg,
  lab_building: labBuildingImg,
  utility_facility: utilityFacilityImg,
};

export function resolveBuildingImage(
  building: Pick<MapBuilding, "category">,
  introEvent?: Pick<BuildingEventDefinition, "imageKey">,
): string | undefined {
  if (building.category) {
    return BUILDING_CATEGORY_IMAGES[building.category];
  }
  if (introEvent?.imageKey) {
    return NORMAL_BUILDING_IMAGES[introEvent.imageKey];
  }
  return undefined;
}

export const EMPTY_BUILDING_DESTINATION_INDEX: BuildingDestinationIndex = {
  allBuildingsById: new Map(),
  landmarkBuildingByRoadNode: new Map(),
  landmarkBuildingById: new Map(),
  staticRecommendedDestinations: [],
};

let lastIndexedBuildings: readonly MapBuilding[] = EMPTY_MAP_BUILDINGS;
let lastDestinationIndex: BuildingDestinationIndex =
  EMPTY_BUILDING_DESTINATION_INDEX;

export function buildBuildingDestinationIndex(
  buildings: readonly MapBuilding[],
): BuildingDestinationIndex {
  if (buildings.length === 0) {
    return EMPTY_BUILDING_DESTINATION_INDEX;
  }

  const landmarkBuildings = buildings.filter(
    (building): building is LandmarkBuilding =>
      Boolean(building.name && building.category),
  );

  return {
    allBuildingsById: new Map(
      buildings.map((building) => [building.id, building]),
    ),
    landmarkBuildingByRoadNode: new Map(
      landmarkBuildings.map((building) => [building.roadNodeId, building]),
    ),
    landmarkBuildingById: new Map(
      landmarkBuildings.map((building) => [
        building.id,
        {
          building,
          center: getBuildingCenter(building),
        },
      ]),
    ),
    staticRecommendedDestinations: landmarkBuildings.map((building) => ({
      id: `landmark-${building.id}`,
      nodeId: building.roadNodeId,
      buildingId: building.id,
      name: building.name,
      category: "LANDMARK" as const,
      buildingCategory: building.category,
    })),
  };
}

export function getBuildingDestinationIndex(
  buildings: readonly MapBuilding[],
): BuildingDestinationIndex {
  if (buildings === lastIndexedBuildings) {
    return lastDestinationIndex;
  }
  lastIndexedBuildings = buildings;
  lastDestinationIndex = buildBuildingDestinationIndex(buildings);
  return lastDestinationIndex;
}

export function useBuildingDestinationIndex(): BuildingDestinationIndex {
  const buildings = useMapBuildings();
  return getBuildingDestinationIndex(buildings);
}
