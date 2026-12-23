import type { WorkoutPlanV1 } from '../types/workout';

export const DEFAULT_PLAN: WorkoutPlanV1 = {
  "schema_version": "workout-plan.v1",
  "plan_id": "plan_202612_r1",
  "created_at": "2026-12-24T05:30:00+08:00",
  "created_by": "健身教练",
  "cycle_note": "四天一轮（推→拉→腿→休），漏练接着轮转不补双课；奇数轮推日正常握卧推 8×8、拉日垂直优先，第 1 轮腿日含悬垂屈膝举腿（替代动作：仰卧反向卷腹）。",
  "days": [
    {
      "day_id": "r1_push",
      "round": 1,
      "day_type": "推",
      "title": "第 1 轮 · 推（正常握）",
      "bench_grip": "正常握",
      "pull_priority": null,
      "coach_notes": "首轮正常握保守试重，务必先架好安全杠。首组 20 kg×8 若稳定且剩 3–4 次余力，再按同重量 8×8 执行；若偏重则改 4–6×6–8 适应组。",
      "exercises": [
        {
          "order": 1,
          "exercise_id": "barbell_bench_press",
          "name": "平板杠铃卧推",
          "optional": false,
          "grip": "正常握",
          "mode": "同重量8×8",
          "load_basis": "杠铃总重",
          "cues": "肩胛收紧下沉，脚踩实地面，杠铃落点下胸；出现明显疼痛或失控立即停组。",
          "last_summary": null,
          "recommended_rest_sec": 180,
          "recommended_rest_range_sec": [
            150,
            240
          ],
          "alternatives": [],
          "warmup_sets": [
            {
              "set_index": 1,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 4,
              "recommended_rest_sec": 120,
              "note": "空杆试重评估稳定度与余力"
            }
          ],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 2,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 3,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 4,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 5,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 6,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 7,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 8,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": 2,
              "recommended_rest_sec": 180
            }
          ]
        },
        {
          "order": 2,
          "exercise_id": "dumbbell_lateral_raise",
          "name": "侧平举",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "单只哑铃",
          "cues": "肩中束发力，微屈肘，不耸肩甩腰，下放控制速度。",
          "last_summary": "暂无历史记录，建议从每手 4 kg 试起。",
          "recommended_rest_sec": 75,
          "recommended_rest_range_sec": [
            60,
            90
          ],
          "alternatives": [],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": 4,
              "target_reps": 15,
              "target_reps_range": [
                12,
                20
              ],
              "target_rir": 2,
              "recommended_rest_sec": 75
            },
            {
              "set_index": 2,
              "target_weight_kg": 4,
              "target_reps": 15,
              "target_reps_range": [
                12,
                20
              ],
              "target_rir": 2,
              "recommended_rest_sec": 75
            }
          ]
        },
        {
          "order": 3,
          "exercise_id": "push_up",
          "name": "俯卧撑",
          "optional": true,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "自重",
          "cues": "可选 1–2 组，不追力竭；卧推后若无余力可直接跳过，不额外加三头孤立。",
          "last_summary": null,
          "recommended_rest_sec": 90,
          "recommended_rest_range_sec": [
            60,
            120
          ],
          "alternatives": [],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": null,
              "target_rir": 2,
              "recommended_rest_sec": 90
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": null,
              "target_rir": 2,
              "recommended_rest_sec": 90
            }
          ]
        }
      ]
    },
    {
      "day_id": "r1_pull",
      "round": 1,
      "day_type": "拉",
      "title": "第 1 轮 · 拉（垂直优先）",
      "bench_grip": null,
      "pull_priority": "垂直优先",
      "coach_notes": "奇数轮优先练垂直拉（正手引体 3 组 + 反手引体 2 组），再做胸托划船 3 组；自重不足 5 次时用助力并如实选「助力」口径。",
      "exercises": [
        {
          "order": 1,
          "exercise_id": "pull_up_overhand",
          "name": "正手引体",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "自重",
          "cues": "先沉肩再拉起，控制下放；不足 5 次请切助力口径记录助力重量。",
          "last_summary": null,
          "recommended_rest_sec": 150,
          "recommended_rest_range_sec": [
            120,
            180
          ],
          "alternatives": [],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            },
            {
              "set_index": 3,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            }
          ]
        },
        {
          "order": 2,
          "exercise_id": "chin_up_underhand",
          "name": "反手引体",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "自重",
          "cues": "与正手引体分开追踪进度，每组留约 2 次余力。",
          "last_summary": null,
          "recommended_rest_sec": 150,
          "recommended_rest_range_sec": [
            120,
            180
          ],
          "alternatives": [],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            }
          ]
        },
        {
          "order": 3,
          "exercise_id": "chest_supported_row",
          "name": "胸托划船",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "器械读数",
          "cues": "胸部贴稳靠垫，避免借腰力，顶峰略作停顿。",
          "last_summary": null,
          "recommended_rest_sec": 120,
          "recommended_rest_range_sec": [
            90,
            150
          ],
          "alternatives": [],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": 10,
              "target_reps_range": [
                8,
                12
              ],
              "target_rir": 2,
              "recommended_rest_sec": 120
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": 10,
              "target_reps_range": [
                8,
                12
              ],
              "target_rir": 2,
              "recommended_rest_sec": 120
            },
            {
              "set_index": 3,
              "target_weight_kg": null,
              "target_reps": 10,
              "target_reps_range": [
                8,
                12
              ],
              "target_rir": 2,
              "recommended_rest_sec": 120
            }
          ]
        }
      ]
    },
    {
      "day_id": "r1_legs",
      "round": 1,
      "day_type": "腿",
      "title": "第 1 轮 · 腿",
      "bench_grip": null,
      "pull_priority": null,
      "coach_notes": "深蹲务必用安全杠；悬垂屈膝举腿若握不住或肩部不适，直接在 App 内一键切换替代动作「仰卧反向卷腹 2×10–15」。",
      "exercises": [
        {
          "order": 1,
          "exercise_id": "barbell_back_squat",
          "name": "深蹲",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "杠铃总重",
          "cues": "核心绷紧，膝盖顺脚尖方向，使用安全杠。",
          "last_summary": null,
          "recommended_rest_sec": 180,
          "recommended_rest_range_sec": [
            150,
            240
          ],
          "alternatives": [],
          "warmup_sets": [
            {
              "set_index": 1,
              "target_weight_kg": 20,
              "target_reps": 8,
              "target_rir": null,
              "recommended_rest_sec": 90,
              "note": "空杆热身找轨迹"
            }
          ],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 180
            },
            {
              "set_index": 3,
              "target_weight_kg": null,
              "target_reps": 6,
              "target_reps_range": [
                5,
                8
              ],
              "target_rir": 2,
              "recommended_rest_sec": 180
            }
          ]
        },
        {
          "order": 2,
          "exercise_id": "romanian_deadlift",
          "name": "罗马尼亚硬拉",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "杠铃总重",
          "cues": "髋铰链主导，杠铃贴近大腿前侧下放，不追求触地，保持背部中立。",
          "last_summary": null,
          "recommended_rest_sec": 150,
          "recommended_rest_range_sec": [
            120,
            180
          ],
          "alternatives": [],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": 9,
              "target_reps_range": [
                8,
                10
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": 9,
              "target_reps_range": [
                8,
                10
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            },
            {
              "set_index": 3,
              "target_weight_kg": null,
              "target_reps": 9,
              "target_reps_range": [
                8,
                10
              ],
              "target_rir": 2,
              "recommended_rest_sec": 150
            }
          ]
        },
        {
          "order": 3,
          "exercise_id": "hanging_knee_raise",
          "name": "悬垂屈膝举腿",
          "optional": false,
          "grip": "不适用",
          "mode": "常规",
          "load_basis": "自重",
          "cues": "卷起骨盆，慢放控制，不借惯性甩腿。",
          "last_summary": null,
          "recommended_rest_sec": 75,
          "recommended_rest_range_sec": [
            60,
            90
          ],
          "alternatives": [
            {
              "exercise_id": "reverse_crunch",
              "name": "仰卧反向卷腹",
              "load_basis": "自重",
              "target_sets": 2,
              "target_reps_range": [
                10,
                15
              ],
              "recommended_rest_sec": 60,
              "reason": "握不住、悬垂时肩不舒服或无法完成 6 次干净动作时切换"
            }
          ],
          "warmup_sets": [],
          "working_sets": [
            {
              "set_index": 1,
              "target_weight_kg": null,
              "target_reps": 8,
              "target_reps_range": [
                6,
                10
              ],
              "target_rir": 2,
              "recommended_rest_sec": 75
            },
            {
              "set_index": 2,
              "target_weight_kg": null,
              "target_reps": 8,
              "target_reps_range": [
                6,
                10
              ],
              "target_rir": 2,
              "recommended_rest_sec": 75
            }
          ]
        }
      ]
    },
    {
      "day_id": "r1_rest",
      "round": 1,
      "day_type": "休",
      "title": "第 1 轮 · 休息日",
      "bench_grip": null,
      "pull_priority": null,
      "coach_notes": "不安排力量训练。视恢复状态可进行 30 分钟轻松坡走或单车有氧（能说短句强度）。",
      "exercises": []
    }
  ]
};
