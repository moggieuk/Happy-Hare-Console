<!--
  Happy Hare Console
  Scene part: a unit's footer

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The strip under a unit's gate pills: its logo and name, then temperature, humidity and the heater or
        drying state

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import type { rack } from '../model/rack.ts'

type Footer = NonNullable<NonNullable<ReturnType<typeof rack>['rackDrawing']>['footers'][number]['strip']>
defineProps<{ strip: Footer }>()
</script>

<template>
  <defs>
    <clipPath :id="`unit-footer-${strip.name}`">
      <rect :x="strip.left" :y="strip.top" :width="strip.right - strip.left - 8" height="46" />
    </clipPath>
  </defs>
  <g
    data-part="unit-footer"
    :data-unit="strip.name"
    :data-tooltip="strip.details || undefined"
    :clip-path="`url(#unit-footer-${strip.name})`"
    font-size="11"
    fill="var(--scene-text, #304c65)"
  >
    <rect
      v-if="strip.details"
      :x="strip.left"
      :y="strip.top"
      :width="strip.right - strip.left"
      height="46"
      fill="transparent"
    />
    <template v-if="strip.logo">
      <path
        :d="strip.logo.path"
        :transform="strip.logo.transform"
        data-part="unit-logo"
        fill="var(--scene-text, #304c65)"
        opacity=".7"
      />
      <template v-if="strip.rule !== null">
        <defs>
          <linearGradient
            :id="`unit-footer-${strip.name}-rule`"
            gradientUnits="userSpaceOnUse"
            x1="0"
            :y1="strip.top + 3"
            x2="0"
            :y2="strip.top + 43"
          >
            <stop stop-color="var(--scene-border, #96abba)" stop-opacity="0" />
            <stop offset=".3" stop-color="var(--scene-border, #96abba)" stop-opacity=".8" />
            <stop offset=".7" stop-color="var(--scene-border, #96abba)" stop-opacity=".8" />
            <stop offset="1" stop-color="var(--scene-border, #96abba)" stop-opacity="0" />
          </linearGradient>
        </defs>
        <rect
          data-part="unit-logo-rule"
          :x="strip.rule - 0.4"
          :y="strip.top + 3"
          width=".8"
          height="40"
          :fill="`url(#unit-footer-${strip.name}-rule)`"
        />
      </template>
    </template>
    <template v-if="strip.title">
      <defs v-if="strip.title.clip !== null">
        <clipPath :id="`unit-footer-${strip.name}-name`">
          <rect :x="strip.left" :y="strip.top" :width="strip.title.clip" height="46" />
        </clipPath>
      </defs>
      <text
        data-part="unit-name"
        :clip-path="strip.title.clip !== null ? `url(#unit-footer-${strip.name}-name)` : undefined"
        :x="strip.title.x"
        :y="strip.title.y"
        dominant-baseline="middle"
        >{{ strip.title.text }}</text
      >
    </template>
    <g data-part="unit-climate" :data-tooltip="strip.tooltip || undefined" font-size="10">
      <template v-for="reading in strip.readings" :key="reading.x">
        <path
          v-if="reading.icon"
          :d="reading.icon.path"
          :transform="reading.icon.transform"
          :fill="reading.icon.color"
        />
        <text :x="reading.x" :y="strip.row" dominant-baseline="middle">{{ reading.text }}</text>
      </template>
      <path
        v-if="strip.fan"
        :d="strip.fan.icon.path"
        :transform="strip.fan.icon.transform"
        data-part="unit-fan"
        :data-running="strip.fan.running"
        :data-tooltip="strip.fan.tooltip || undefined"
        :fill="strip.fan.running ? '#00bcd4' : 'var(--scene-text, #304c65)'"
        :opacity="strip.fan.running ? 1 : 0.4"
      />
      <template v-if="strip.heater">
        <text
          v-if="strip.heater.text"
          :x="strip.heater.end"
          :y="strip.row"
          text-anchor="end"
          dominant-baseline="middle"
          >{{ strip.heater.text }}</text
        >
        <path
          :d="strip.heater.icon.path"
          :transform="strip.heater.icon.transform"
          data-part="unit-heater"
          fill="#f44336"
        />
      </template>
    </g>
  </g>
</template>
