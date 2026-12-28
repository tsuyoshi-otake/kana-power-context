/-!
Integer model of the A4 contrast mask in ocr/contrast.js.
Each pixel supplies a centre and the luminances in its fixed window.
The downstream function can include any fixed recognizer and weights.
Only Lean core is used.
-/
namespace Paper

abbrev Window := Int × List Int

noncomputable def affine (c b : Int) (w : Window) : Window :=
  (c * w.1 + b, w.2.map (fun x => c * x + b))

-- Sum of differences = area * centre - window sum, with no division.
def residual (y : Int) : List Int → Int
  | [] => 0
  | x :: xs => (y - x) + residual y xs

def contrast (w : Window) := residual w.1 w.2

theorem residual_affine (c b y : Int) (xs : List Int) :
    residual (c*y+b) (xs.map (fun x => c*x+b)) = c * residual y xs := by
  induction xs with
  | nil => simp [residual]
  | cons x xs ih =>
    simp only [List.map_cons, residual, Int.add_sub_add_right, ih,
      Int.mul_add, Int.mul_sub]

theorem contrasts_affine (c b : Int) (ws : List Window) :
    (ws.map (affine c b)).map contrast =
      (ws.map contrast).map (fun z => c*z) := by
  induction ws with
  | nil => rfl
  | cons w ws ih =>
    have h : contrast (affine c b w) = c * contrast w :=
      residual_affine c b w.1 w.2
    simp only [List.map_cons, h, ih]

-- Choose the first residual with greatest magnitude, including ties.
def pivot : List Int → Int
  | [] => 0
  | x :: xs =>
    let r := pivot xs
    if x.natAbs < r.natAbs then r else x

theorem pivot_scale (c : Int) (hc : c ≠ 0) (xs : List Int) :
    pivot (xs.map (fun x => c*x)) = c * pivot xs := by
  induction xs with
  | nil => simp [pivot]
  | cons x xs ih =>
    simp only [List.map_cons, pivot, ih, Int.natAbs_mul,
      Nat.mul_lt_mul_left (Int.natAbs_pos.mpr hc)]
    by_cases h : x.natAbs < (pivot xs).natAbs
    · simp only [if_pos h]
    · simp only [if_neg h]

theorem square_positive {c : Int} (hc : c ≠ 0) : 0 < c*c := by
  cases Int.lt_trichotomy c 0 with
  | inl h => simpa only [Int.mul_zero] using Int.mul_lt_mul_of_neg_left h h
  | inr h =>
    cases h with
    | inl e => exact False.elim (hc e)
    | inr p => exact Int.mul_pos p p

-- JS compares the signs of the two factors without forming the product.
def bit (t r d : Int) : Bool := decide (0 < r * (255*d - t*r))

theorem bit_scale (t c r d : Int) (hc : c ≠ 0) :
    bit t (c*r) (c*d) = bit t r d := by
  have eqn : (c*r) * (255*(c*d) - t*(c*r)) = (c*c) * (r * (255*d - t*r)) := by
    rw [Int.mul_left_comm 255 c d, Int.mul_left_comm t c r, ← Int.mul_sub,
        Int.mul_assoc c r, Int.mul_left_comm r c, ← Int.mul_assoc]
  have pos : (0 < (c*c) * (r * (255*d - t*r))) ↔ (0 < r * (255*d - t*r)) := by
    simpa only [Int.mul_zero] using
      (Int.mul_lt_mul_left (b := 0) (c := r * (255*d - t*r)) (square_positive hc))
  simp only [bit, eqn, pos]

theorem bits_scale (t c r : Int) (hc : c ≠ 0) (ds : List Int) :
    (ds.map (fun d => c*d)).map (bit t (c*r)) = ds.map (bit t r) := by
  induction ds with
  | nil => rfl
  | cons d ds ih => simp only [List.map_cons, bit_scale t c r d hc, ih]

noncomputable def mask (t : Int) (ws : List Window) : List Bool :=
  let ds := ws.map contrast
  ds.map (bit t (pivot ds))

theorem mask_affine (t c b : Int) (hc : c ≠ 0) (ws : List Window) :
    mask t (ws.map (affine c b)) = mask t ws := by
  unfold mask
  simp only [contrasts_affine, pivot_scale c hc, bits_scale t c _ hc]

-- Also covers exact rational exposure changes: q * Y' = p * Y + b.
theorem output_affine {α : Type} (recognize : List Bool → α)
    (t p q b : Int) (hp : p ≠ 0) (hq : q ≠ 0) (before after : List Window)
    (h : after.map (affine q 0) = before.map (affine p b)) :
    recognize (mask t after) = recognize (mask t before) := by
  have m := mask_affine t q 0 hq after
  rw [h, mask_affine t p b hp] at m
  exact congrArg recognize m.symm

end Paper

#check Paper.mask_affine
#check Paper.output_affine
