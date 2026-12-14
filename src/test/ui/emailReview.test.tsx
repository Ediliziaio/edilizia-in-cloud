import { it,expect } from "vitest";
import {inspectCampaign} from "@/components/email-marketing/CampaignReview";
it("riconosce segnaposto, ancore vuote e indirizzi non sicuri senza aprire link",()=>{
  const report=inspectCampaign(`<a href="https://example.test">ok</a><a href="{{unsubscribe_url}}">stop</a><a href="#">x</a><a href="javascript:void(0)">bad</a><img src="a"><a href="tel:+390000">call</a>`);
  expect(report.invalid).toEqual(["#","javascript:void(0)"]);
  expect(report.images).toBe(1);
});
