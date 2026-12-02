// Mirrors the DTOs of services/meal-planning (JSON is camelCase, enums are camelCase strings).

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export const MealTypes: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export const MealTypeLabels: Record<MealType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

export interface NutritionFacts {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export interface MealItem {
  id: string;
  sourceType: 'food' | 'recipe';
  sourceId: string;
  name: string;
  amount: number;
  unit: 'g' | 'serving';
  consumed: boolean;
  consumedAt: string | null;
  nutrition: NutritionFacts;
}

export interface Meal {
  id: string;
  mealType: MealType;
  items: MealItem[];
  planned: NutritionFacts;
  consumed: NutritionFacts;
}

export interface MealPlan {
  id: string;
  planDate: string; // yyyy-MM-dd
  version: number;
  meals: Meal[];
  planned: NutritionFacts;
  consumed: NutritionFacts;
}

export interface MealPlanSummary {
  id: string;
  planDate: string;
  version: number;
  planned: NutritionFacts;
  consumed: NutritionFacts;
}

export interface PagedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface Food {
  id: number;
  name: string;
  category: string;
  kcalPer100G: number;
  proteinPer100G: number;
  fatPer100G: number;
  carbsPer100G: number;
}

export interface RecipeSummary {
  id: string;
  title: string;
  description: string | null;
  servings: number;
  isMine: boolean;
  nutritionPerServing: NutritionFacts;
  suitable: boolean;
}

// Exactly one of foodId / recipeId. Amount is grams for a food, servings for a recipe.
export interface NewMealItem {
  foodId?: number;
  recipeId?: string;
  amount: number;
}

// 422 body when the item conflicts with the user's dietary preferences.
export interface DietaryConflictResponse {
  message: string;
  conflicts: DietaryConflict[];
}

// ---- Recipes ----

export interface RecipeIngredient {
  foodId: number;
  foodName: string;
  amountG: number;
  nutrition: NutritionFacts;
}

export interface Recipe {
  id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  servings: number;
  isMine: boolean;
  createdAt: string;
  updatedAt: string;
  ingredients: RecipeIngredient[];
  nutrition: NutritionFacts;
  nutritionPerServing: NutritionFacts;
  conflicts: DietaryConflict[];
}

export interface RecipeRequest {
  title: string;
  description: string | null;
  instructions: string | null;
  servings: number;
  ingredients: { foodId: number; amountG: number }[];
}

// ---- Dietary preferences ----

export interface DietaryConflict {
  foodId: number;
  foodName: string;
  category: string;
  reason: 'excludedFood' | 'excludedCategory';
}

export interface FoodCategory {
  name: string;
  foodCount: number;
}

export interface DietaryPreferences {
  excludedCategories: string[];
  excludedFoods: { id: number; name: string; category: string }[];
  updatedAt: string | null;
}
