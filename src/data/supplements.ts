import proteinImage from "@/assets/supplements/protein-powder.jpg";
import preWorkoutImage from "@/assets/supplements/pre-workout.jpg";
import vitaminsImage from "@/assets/supplements/vitamins.jpg";
import bcaaImage from "@/assets/supplements/bcaa.jpg";
import massGainerImage from "@/assets/supplements/mass-gainer.jpg";
import creatineImage from "@/assets/supplements/creatine.jpg";

export interface Product {
  id: string;
  name: string;
  price: number;
  originalPrice?: number;
  image: string;
  category: string;
  rating: number;
  reviews: number;
  badge?: string;
  description: string;
}

export interface SupplementProduct extends Product {
  images: string[];
  fullDescription: string;
  benefits: string[];
  supplementFacts: Record<string, string>;
  ingredients: string;
  usage: string;
}

export const FREE_SHIPPING_THRESHOLD = 50;
export const STANDARD_SHIPPING_FEE = 5.99;

export const SUPPLEMENTS: SupplementProduct[] = [
  {
    id: "1",
    name: "Premium Whey Protein",
    price: 49.99,
    originalPrice: 69.99,
    image: proteinImage,
    images: [proteinImage],
    category: "Protein",
    rating: 4.8,
    reviews: 324,
    badge: "Best Seller",
    description: "High quality whey protein isolate for muscle growth and recovery",
    fullDescription:
      "Our Premium Whey Protein is formulated with the highest quality whey protein isolate to support muscle growth, recovery, and overall fitness goals. Each serving delivers 25g of pure protein with minimal carbs and fat.",
    benefits: [
      "25g of protein per serving",
      "Fast-absorbing whey isolate",
      "Supports muscle growth and recovery",
      "Low in carbs and fat",
      "Mixes smoothly in water or milk",
    ],
    supplementFacts: {
      servingSize: "1 scoop (30g)",
      servingsPerContainer: "30",
      calories: "120",
      protein: "25g",
      carbs: "2g",
      fat: "1g",
    },
    ingredients:
      "Whey Protein Isolate, Natural Flavors, Cocoa Powder, Stevia Extract, Sunflower Lecithin",
    usage:
      "Mix 1 scoop with 8-10oz of water or milk. Consume post-workout or between meals for optimal results.",
  },
  {
    id: "2",
    name: "Pre-Workout Energy Boost",
    price: 39.99,
    image: preWorkoutImage,
    images: [preWorkoutImage],
    category: "Pre-Workout",
    rating: 4.6,
    reviews: 256,
    description: "Enhanced energy and focus for intense workout sessions",
    fullDescription:
      "Our Pre-Workout Energy Boost is designed to maximize your training intensity with a research-backed blend of caffeine, beta-alanine, and L-citrulline for clean energy, endurance, and focus.",
    benefits: [
      "Increased energy and mental focus",
      "Enhanced workout performance and power output",
      "Improved muscular endurance",
      "Better blood flow and muscle pumps",
      "Zero added sugar",
    ],
    supplementFacts: {
      servingSize: "1 scoop (15g)",
      servingsPerContainer: "30",
      calories: "10",
      caffeine: "200mg",
      betaAlanine: "3g",
      citrulline: "2g",
    },
    ingredients:
      "L-Citrulline, Beta-Alanine, Caffeine Anhydrous, Natural Flavors, Citric Acid, Stevia Extract",
    usage:
      "Mix 1 scoop with 8oz of cold water and consume 15-30 minutes before workout. Do not exceed 1 serving per day.",
  },
  {
    id: "3",
    name: "Daily Multivitamin",
    price: 29.99,
    originalPrice: 39.99,
    image: vitaminsImage,
    images: [vitaminsImage],
    category: "Vitamins",
    rating: 4.7,
    reviews: 189,
    description: "Complete vitamin and mineral support for overall health",
    fullDescription:
      "Our Daily Multivitamin provides comprehensive micronutrient support with essential vitamins and chelated minerals to fill nutritional gaps and support active recovery, immunity, and daily energy.",
    benefits: [
      "Complete vitamin and mineral profile",
      "Supports immune system function",
      "Aids cellular energy metabolism",
      "Promotes bone and muscle health",
      "Easy-to-swallow daily capsules",
    ],
    supplementFacts: {
      servingSize: "2 capsules",
      servingsPerContainer: "30",
      vitaminC: "90mg",
      vitaminD: "1000IU",
      vitaminB12: "6mcg",
      iron: "18mg",
    },
    ingredients:
      "Ascorbic Acid (Vitamin C), Cholecalciferol (Vitamin D3), Methylcobalamin (Vitamin B12), Ferrous Bisglycinate (Iron), Calcium Citrate, Magnesium Oxide, Zinc Citrate",
    usage:
      "Take 2 capsules daily with a meal or as directed by your healthcare professional.",
  },
  {
    id: "4",
    name: "BCAA Recovery Formula",
    price: 34.99,
    image: bcaaImage,
    images: [bcaaImage],
    category: "BCAA",
    rating: 4.5,
    reviews: 142,
    badge: "New",
    description: "Branched-chain amino acids for faster muscle recovery",
    fullDescription:
      "Our BCAA Recovery Formula delivers an optimal 2:1:1 ratio of L-Leucine, L-Isoleucine, and L-Valine alongside hydrating electrolytes to reduce muscle soreness and support lean muscle preservation.",
    benefits: [
      "7g instantized BCAAs in a 2:1:1 ratio",
      "Helps reduce exercise-induced muscle soreness",
      "Supports intra-workout hydration with electrolytes",
      "Helps preserve lean muscle during cutting",
      "Refreshing, sugar-free fruit blend",
    ],
    supplementFacts: {
      servingSize: "1 scoop (12g)",
      servingsPerContainer: "30",
      calories: "5",
      lLeucine: "3.5g",
      lIsoleucine: "1.75g",
      lValine: "1.75g",
    },
    ingredients:
      "Instantized BCAA Blend (L-Leucine, L-Isoleucine, L-Valine), Coconut Water Powder, Sodium Citrate, Potassium Chloride, Natural Flavors, Citric Acid, Stevia Extract",
    usage:
      "Mix 1 scoop with 10-12oz of cold water and sip during or immediately after your workout.",
  },
  {
    id: "5",
    name: "Mass Gainer Pro",
    price: 59.99,
    originalPrice: 79.99,
    image: massGainerImage,
    images: [massGainerImage],
    category: "Mass Gainer",
    rating: 4.9,
    reviews: 412,
    description: "High-calorie formula for serious muscle and weight gain",
    fullDescription:
      "Mass Gainer Pro is engineered for hard-gainers and strength athletes seeking clean surplus calories. Each serving pairs complex oat and sweet potato carbohydrates with multi-phase whey and casein proteins.",
    benefits: [
      "1,250 clean calories per full serving",
      "50g blended fast and slow-release protein",
      "Complex whole-food carbohydrate sources",
      "Enriched with digestive enzymes for easy absorption",
      "Supports size and strength plateaus",
    ],
    supplementFacts: {
      servingSize: "2 scoops (250g)",
      servingsPerContainer: "12",
      calories: "1250",
      protein: "50g",
      carbs: "215g",
      fat: "10g",
    },
    ingredients:
      "Oat Flour, Maltodextrin, Whey Protein Concentrate, Micellar Casein, Sweet Potato Powder, MCT Oil Powder, Cocoa, Natural Flavors, Digestive Enzyme Blend",
    usage:
      "Blend 1-2 scoops with 16-20oz of cold water or milk once daily between meals or post-workout.",
  },
  {
    id: "6",
    name: "Creatine Monohydrate",
    price: 24.99,
    image: creatineImage,
    images: [creatineImage],
    category: "Creatine",
    rating: 4.8,
    reviews: 378,
    badge: "Best Seller",
    description: "Pure creatine for strength and power enhancement",
    fullDescription:
      "100% pure micronized Creatine Monohydrate with zero fillers or artificial additives. Clinically studied to replenish ATP stores, boost high-intensity strength output, and support lean muscle volume.",
    benefits: [
      "5g pure micronized creatine monohydrate per scoop",
      "Supports explosive strength and sprint power",
      "Enhances cellular ATP regeneration",
      "Unflavored and stacks easily with any shake",
      "Third-party tested for purity",
    ],
    supplementFacts: {
      servingSize: "1 scoop (5g)",
      servingsPerContainer: "60",
      calories: "0",
      creatineMonohydrate: "5g",
    },
    ingredients: "100% Pure Micronized Creatine Monohydrate",
    usage:
      "Mix 1 scoop (5g) daily into water, juice, or your post-workout protein shake. Stay well hydrated throughout the day.",
  },
];

export const SUPPLEMENTS_BY_ID: Record<string, SupplementProduct> = Object.fromEntries(
  SUPPLEMENTS.map((product) => [product.id, product])
);

export function getSupplementById(id?: string): SupplementProduct | undefined {
  if (!id) return undefined;
  return SUPPLEMENTS_BY_ID[id];
}
