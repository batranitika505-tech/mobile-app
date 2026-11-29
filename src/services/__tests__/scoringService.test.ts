/**
 * Scoring Service Unit Tests
 * Milestone 2B / 5: JalRakshak Gameplay Scoring
 *
 * Verifies:
 * 1. Sustainable answer awards the configured XP and coins.
 * 2. Partially sustainable answer awards the configured XP and coins.
 * 3. Unsustainable answer awards the configured XP and coins.
 * 4. First scenario completion calculates decision rewards plus completion bonus.
 * 5. Already-completed scenario awards exactly 0 XP and 0 coins, including per-question rewards.
 */

import { scoringService } from '../scoringService';
import { SCORING_RULES } from '../../constants/scoring';
import { DecisionChoice, Scenario } from '../../types/game';

// Realistic Scenario fixture based on JalRakshak conservation scenarios
const realisticScenarioFixture: Scenario = {
  id: 'drought_borewell_crisis',
  moduleId: 'drought',
  number: 1,
  title: 'Borewell Over-Extraction Crisis',
  subtitle: 'Falling Static Water Tables in Deep Aquifers',
  description: 'Manage severe aquifer depletion during prolonged meteorological drought.',
  situation: 'Static groundwater levels have fallen past 120 meters in the block.',
  learningObjectives: [
    'Understand cone of depression and competitive aquifer extraction.',
    'Implement extraction caps and demand-side management.',
  ],
  bonusXp: 50,
  bonusCoins: 5,
  questions: [
    {
      id: 'q1_drilling_moratorium',
      question: 'How should the groundwater authority respond to deep drilling requests?',
      situationContext: 'Drilling contractors offer deep rigs to tap fossil aquifers.',
      choices: [
        {
          id: 'q1_c1_moratorium',
          text: 'Impose immediate moratorium on deep drilling and audit extraction.',
          outcome: 'sustainable',
          explanation: 'Halting deep drilling prevents irreversible mining of fossil aquifers.',
        },
        {
          id: 'q1_c2_night_metering',
          text: 'Permit drilling only with night hours metered electrical power.',
          outcome: 'partially_sustainable',
          explanation: 'Power scheduling reduces peak loss but leaves structural deficit.',
        },
        {
          id: 'q1_c3_subsidize_rigs',
          text: 'Subsidize deeper drilling equipment for all landowners equally.',
          outcome: 'unsustainable',
          explanation: 'Subsidizing deeper borewells accelerates competitive aquifer collapse.',
        },
      ],
    },
    {
      id: 'q2_irrigation_method',
      question: 'What irrigation technique should replace flood irrigation for orchards?',
      situationContext: 'High heat causes 40% surface evaporation in earth furrows.',
      choices: [
        {
          id: 'q2_c1_subsurface_drip',
          text: 'Transition orchards to subsurface drip irrigation with sensors.',
          outcome: 'sustainable',
          explanation: 'Subsurface drip applies moisture directly to root zones without evaporation.',
        },
        {
          id: 'q2_c2_lined_furrows',
          text: 'Line existing earthen furrows with plastic sheeting.',
          outcome: 'partially_sustainable',
          explanation: 'Plastic reduces seepage but water surfaces still evaporate heavily.',
        },
        {
          id: 'q2_c3_longer_pumping',
          text: 'Increase daytime pump run-time to soak soil deeper.',
          outcome: 'unsustainable',
          explanation: 'Prolonged pumping in heat leads to salinization and extreme waste.',
        },
      ],
    },
    {
      id: 'q3_potable_allocation',
      question: 'How should community drinking water be prioritized during drought?',
      situationContext: 'Village handpumps are failing as water tables recede.',
      choices: [
        {
          id: 'q3_c1_ringfence_drinking',
          text: 'Ring-fence high-yielding public wells strictly for potable domestic use.',
          outcome: 'sustainable',
          explanation: 'Domestic water security takes statutory precedence over irrigation.',
        },
        {
          id: 'q3_c2_deepen_pumps_only',
          text: 'Deepen handpumps without restricting nearby farm tube-wells.',
          outcome: 'partially_sustainable',
          explanation: 'Deepening intake provides short-term relief until neighboring draft drops it again.',
        },
        {
          id: 'q3_c3_unregulated_tankers',
          text: 'Allow private tankers unrestricted commercial extraction for resale.',
          outcome: 'unsustainable',
          explanation: 'Commercial tanker mining worsens acute cone depression and leaves poor families dry.',
        },
      ],
    },
  ],
};

describe('scoringService - evaluateChoice', () => {
  // Requirement 1
  test('1. Sustainable answer awards the configured XP and coins', () => {
    const sustainableChoice: DecisionChoice = {
      id: 'choice_sus_1',
      text: 'Adopt community rainwater harvesting.',
      outcome: 'sustainable',
      explanation: 'Recharges shallow aquifer sustainably.',
    };

    const evaluation = scoringService.evaluateChoice(sustainableChoice);

    expect(evaluation.outcome).toBe('sustainable');
    expect(evaluation.xp).toBe(SCORING_RULES.SUSTAINABLE.xp);
    expect(evaluation.coins).toBe(SCORING_RULES.SUSTAINABLE.coins);
    expect(evaluation.explanation).toBe(sustainableChoice.explanation);
    expect(evaluation.xp).toBe(100);
    expect(evaluation.coins).toBe(10);
  });

  // Requirement 2
  test('2. Partially sustainable answer awards the configured XP and coins', () => {
    const partiallySustainableChoice: DecisionChoice = {
      id: 'choice_part_1',
      text: 'Line open canals with plastic sheets.',
      outcome: 'partially_sustainable',
      explanation: 'Reduces conveyance loss but evaporation remains high.',
    };

    const evaluation = scoringService.evaluateChoice(partiallySustainableChoice);

    expect(evaluation.outcome).toBe('partially_sustainable');
    expect(evaluation.xp).toBe(SCORING_RULES.PARTIALLY_SUSTAINABLE.xp);
    expect(evaluation.coins).toBe(SCORING_RULES.PARTIALLY_SUSTAINABLE.coins);
    expect(evaluation.explanation).toBe(partiallySustainableChoice.explanation);
    expect(evaluation.xp).toBe(40);
    expect(evaluation.coins).toBe(4);
  });

  // Requirement 3
  test('3. Unsustainable answer awards the configured XP and coins', () => {
    const unsustainableChoice: DecisionChoice = {
      id: 'choice_unsus_1',
      text: 'Drill borewells twice as deep with larger pumps.',
      outcome: 'unsustainable',
      explanation: 'Accelerates irreversible aquifer collapse.',
    };

    const evaluation = scoringService.evaluateChoice(unsustainableChoice);

    expect(evaluation.outcome).toBe('unsustainable');
    expect(evaluation.xp).toBe(SCORING_RULES.UNSUSTAINABLE.xp);
    expect(evaluation.coins).toBe(SCORING_RULES.UNSUSTAINABLE.coins);
    expect(evaluation.explanation).toBe(unsustainableChoice.explanation);
    expect(evaluation.xp).toBe(0);
    expect(evaluation.coins).toBe(0);
  });

  test('3b. Fallback handles unrecognized outcome as unsustainable (0 XP, 0 coins)', () => {
    const unknownChoice = {
      id: 'choice_unknown',
      text: 'Unrecognized action',
      outcome: 'invalid_outcome' as any,
      explanation: 'Invalid outcome fallback test',
    };

    const evaluation = scoringService.evaluateChoice(unknownChoice);

    expect(evaluation.outcome).toBe('unsustainable');
    expect(evaluation.xp).toBe(SCORING_RULES.UNSUSTAINABLE.xp);
    expect(evaluation.coins).toBe(SCORING_RULES.UNSUSTAINABLE.coins);
    expect(evaluation.xp).toBe(0);
    expect(evaluation.coins).toBe(0);
  });
});

describe('scoringService - evaluateScenario', () => {
  // Requirement 4
  test('4. First scenario completion calculates decision rewards plus completion bonus', () => {
    // Select 1 sustainable, 1 partially sustainable, 1 unsustainable answer
    const selectedAnswers: Record<string, string> = {
      q1_drilling_moratorium: 'q1_c1_moratorium', // sustainable: 100 XP, 10 coins
      q2_irrigation_method: 'q2_c2_lined_furrows', // partially_sustainable: 40 XP, 4 coins
      q3_potable_allocation: 'q3_c3_unregulated_tankers', // unsustainable: 0 XP, 0 coins
    };

    const isAlreadyCompleted = false;
    const summary = scoringService.evaluateScenario(
      realisticScenarioFixture,
      selectedAnswers,
      isAlreadyCompleted
    );

    // Metadata checks
    expect(summary.scenarioId).toBe('drought_borewell_crisis');
    expect(summary.moduleId).toBe('drought');
    expect(summary.isFirstCompletion).toBe(true);
    expect(typeof summary.completedAt).toBe('string');
    expect(new Date(summary.completedAt).getTime()).not.toBeNaN();

    // Completion bonus checks
    expect(summary.bonusXp).toBe(SCORING_RULES.SCENARIO_COMPLETION_BONUS.xp);
    expect(summary.bonusCoins).toBe(SCORING_RULES.SCENARIO_COMPLETION_BONUS.coins);
    expect(summary.bonusXp).toBe(50);
    expect(summary.bonusCoins).toBe(5);

    // Sum calculation checks:
    // Decision rewards = 100 + 40 + 0 = 140 XP
    // Decision coins = 10 + 4 + 0 = 14 coins
    // Total XP = 140 + 50 (bonus) = 190 XP
    // Total Coins = 14 + 5 (bonus) = 19 coins
    const expectedDecisionsXp =
      SCORING_RULES.SUSTAINABLE.xp +
      SCORING_RULES.PARTIALLY_SUSTAINABLE.xp +
      SCORING_RULES.UNSUSTAINABLE.xp;
    const expectedDecisionsCoins =
      SCORING_RULES.SUSTAINABLE.coins +
      SCORING_RULES.PARTIALLY_SUSTAINABLE.coins +
      SCORING_RULES.UNSUSTAINABLE.coins;

    expect(summary.totalXpEarned).toBe(expectedDecisionsXp + SCORING_RULES.SCENARIO_COMPLETION_BONUS.xp);
    expect(summary.totalCoinsEarned).toBe(expectedDecisionsCoins + SCORING_RULES.SCENARIO_COMPLETION_BONUS.coins);
    expect(summary.totalXpEarned).toBe(190);
    expect(summary.totalCoinsEarned).toBe(19);

    // Per-question submissions breakdown
    expect(summary.questionsAnswered).toHaveLength(3);

    // Question 1: Sustainable
    expect(summary.questionsAnswered[0]).toEqual({
      questionId: 'q1_drilling_moratorium',
      selectedChoiceId: 'q1_c1_moratorium',
      outcome: 'sustainable',
      xpEarned: 100,
      coinsEarned: 10,
      explanation: 'Halting deep drilling prevents irreversible mining of fossil aquifers.',
    });

    // Question 2: Partially Sustainable
    expect(summary.questionsAnswered[1]).toEqual({
      questionId: 'q2_irrigation_method',
      selectedChoiceId: 'q2_c2_lined_furrows',
      outcome: 'partially_sustainable',
      xpEarned: 40,
      coinsEarned: 4,
      explanation: 'Plastic reduces seepage but water surfaces still evaporate heavily.',
    });

    // Question 3: Unsustainable
    expect(summary.questionsAnswered[2]).toEqual({
      questionId: 'q3_potable_allocation',
      selectedChoiceId: 'q3_c3_unregulated_tankers',
      outcome: 'unsustainable',
      xpEarned: 0,
      coinsEarned: 0,
      explanation: 'Commercial tanker mining worsens acute cone depression and leaves poor families dry.',
    });
  });

  test('4b. First completion with all sustainable answers achieves maximum scenario score', () => {
    const allSustainableAnswers: Record<string, string> = {
      q1_drilling_moratorium: 'q1_c1_moratorium', // 100 XP, 10 coins
      q2_irrigation_method: 'q2_c1_subsurface_drip', // 100 XP, 10 coins
      q3_potable_allocation: 'q3_c1_ringfence_drinking', // 100 XP, 10 coins
    };

    const summary = scoringService.evaluateScenario(
      realisticScenarioFixture,
      allSustainableAnswers,
      false
    );

    // 3 * 100 + 50 bonus = 350 XP
    // 3 * 10 + 5 bonus = 35 coins
    expect(summary.totalXpEarned).toBe(350);
    expect(summary.totalCoinsEarned).toBe(35);
    expect(summary.bonusXp).toBe(50);
    expect(summary.bonusCoins).toBe(5);
    expect(summary.isFirstCompletion).toBe(true);

    summary.questionsAnswered.forEach((q) => {
      expect(q.outcome).toBe('sustainable');
      expect(q.xpEarned).toBe(100);
      expect(q.coinsEarned).toBe(10);
    });
  });

  // Requirement 5
  test('5. Already-completed scenario awards exactly 0 XP and 0 coins, including per-question rewards', () => {
    // User replays scenario selecting all sustainable choices
    const allSustainableAnswers: Record<string, string> = {
      q1_drilling_moratorium: 'q1_c1_moratorium',
      q2_irrigation_method: 'q2_c1_subsurface_drip',
      q3_potable_allocation: 'q3_c1_ringfence_drinking',
    };

    const isAlreadyCompleted = true;
    const summary = scoringService.evaluateScenario(
      realisticScenarioFixture,
      allSustainableAnswers,
      isAlreadyCompleted
    );

    // Completion status
    expect(summary.isFirstCompletion).toBe(false);
    expect(summary.scenarioId).toBe(realisticScenarioFixture.id);
    expect(summary.moduleId).toBe(realisticScenarioFixture.moduleId);

    // Total and bonus rewards must be strictly 0
    expect(summary.totalXpEarned).toBe(0);
    expect(summary.totalCoinsEarned).toBe(0);
    expect(summary.bonusXp).toBe(0);
    expect(summary.bonusCoins).toBe(0);

    // Every question reward must be strictly 0 to prevent replay XP inflation
    expect(summary.questionsAnswered).toHaveLength(3);
    for (const q of summary.questionsAnswered) {
      expect(q.xpEarned).toBe(0);
      expect(q.coinsEarned).toBe(0);
      // Outcomes and pedagogical feedback must remain intact
      expect(q.outcome).toBe('sustainable');
      expect(typeof q.explanation).toBe('string');
      expect(q.explanation.length).toBeGreaterThan(0);
    }
  });

  test('5b. Already-completed replay with mixed answers also awards strictly 0 XP and 0 coins', () => {
    const mixedAnswers: Record<string, string> = {
      q1_drilling_moratorium: 'q1_c2_night_metering', // partially_sustainable
      q2_irrigation_method: 'q2_c3_longer_pumping', // unsustainable
      q3_potable_allocation: 'q3_c1_ringfence_drinking', // sustainable
    };

    const summary = scoringService.evaluateScenario(
      realisticScenarioFixture,
      mixedAnswers,
      true
    );

    expect(summary.isFirstCompletion).toBe(false);
    expect(summary.totalXpEarned).toBe(0);
    expect(summary.totalCoinsEarned).toBe(0);
    expect(summary.bonusXp).toBe(0);
    expect(summary.bonusCoins).toBe(0);

    expect(summary.questionsAnswered[0].xpEarned).toBe(0);
    expect(summary.questionsAnswered[0].coinsEarned).toBe(0);
    expect(summary.questionsAnswered[0].outcome).toBe('partially_sustainable');

    expect(summary.questionsAnswered[1].xpEarned).toBe(0);
    expect(summary.questionsAnswered[1].coinsEarned).toBe(0);
    expect(summary.questionsAnswered[1].outcome).toBe('unsustainable');

    expect(summary.questionsAnswered[2].xpEarned).toBe(0);
    expect(summary.questionsAnswered[2].coinsEarned).toBe(0);
    expect(summary.questionsAnswered[2].outcome).toBe('sustainable');
  });
});
