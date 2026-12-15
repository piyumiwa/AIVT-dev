require('dotenv').config();
const pool = require('../../config/database');
const Anthropic = require('@anthropic-ai/sdk');
const anthropic = new Anthropic();

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
};
const FROM = Number(arg('--from'));
const TO = Number(arg('--to'));
if (!FROM || !TO) { console.error('Usage: --from <vulnid> --to <vulnid>'); process.exit(1); }

const DRY_RUN = process.argv.includes('--dry-run');

const VALID_PHASES = ['Development', 'Training', 'Deployment and Use'];
const VALID_ATTRIBUTES = [
  'Accuracy', 'Fairness', 'Privacy', 'Reliability', 'Resiliency', 'Robustness', 'Safety'
];
const VALID_EFFECTS = [
  "0: Correct functioning", "1: Reduced functioning", "2: No actions", "3: Chaotic",
  "4: Directed actions", "5: Random actions OoB", "6: Directed actions OoB"
];
const VALID_ARTIFACTS = [
  "Web Application", "Desktop Application", "API", "Mobile Application", "AI Model (Standalone)", "Dataset",
  "Inference Service", "Edge Device", "Chatbot", "LLM Plugin / Extension", "ML Pipeline",
  "AutoML System", "Recommendation System", "Autonomous Vehicle Software",
  "Smart Contract (AI-integrated)", "Virtual Assistant"
];

function validateClassification(parsed) {
  return {
    phase: VALID_PHASES.includes(parsed.phase) ? parsed.phase : 'Deployment and Use',
    attributes: Array.isArray(parsed.attributes)
      ? parsed.attributes.filter(attr => VALID_ATTRIBUTES.includes(attr))
      : [],
    effect: VALID_EFFECTS.includes(parsed.effect) ? parsed.effect : "1: Reduced functioning",
    artifact: VALID_ARTIFACTS.includes(parsed.artifact)
      ? parsed.artifact
      : "AI Model (Standalone)",
    attr_description: parsed.attr_description || '',
    eff_description: parsed.eff_description || '',
  };
}

async function classifyVulnerability(description) {
  const prompt = `
    You are an AI security analyst. Based on the following CVE description, classify:
    1. Phase: One of ['Development', 'Training', 'Deployment and Use']
    2. Attributes affected (can be multiple): Choose from [Accuracy, Fairness, Privacy, Reliability, Resiliency, Robustness, Safety] 
    3. attr_description: Explanation of the attributes why those are more appropriate
    4. Effect: One of [0: Correct functioning, "1: Reduced functioning", "2: No actions", "3: Chaotic", "4: Directed actions", "5: Random actions OoB", "6: Directed actions OoB"] 
        
        "0: Correct functioning" = At this level there is little to no effect on the functioning of the AI system in general, or other safety controls make sure that any deviation from regular use is corrected before any meaningful change from normal operation is able to manifest. This level is to be used for mostly informational vulnerabilities so they can be monitored in case some other vulnerability or change in environment makes actual exploitation of the vulnerability more feasible or impactful.
        "1: Reduced functioning" = Here the normal functioning of the AI system has been affected in some way, but it still manages to function as it is intended to function, just in some way reduced capacity. Examples are degradation of prediction accuracy, increase in noise of the results, slowness in response times, excessive data/compute usage running up abnormal operating expenses, etc.
        "2: No actions" = At this level the normal operation of the AI system is denied to it’s users and the organisation utilising it, either by making the system unresponsive in totality by overloading the AI system or its functions, or affecting the underlying infrastructure in a way that creates a Denial of Service situation for the system as a whole. Examples include logic bombs, DoS attacks on infrastructure and open APIs, inability to discard malformed data causing ingestion methods to clog up, degrading analysis enough that no meaningful decision on data can be made, etc.
        "3: Chaotic" = At this point the attacker is able to cause the AI system to take actions, but is unable to cause it to take actions that it wouldn’t normally be expected to take, while also not being able to direct which actions precisely the system takes. Examples include affecting self-driving systems in such a way that the vehicle acts erratically, but being unable to cause the system to take specific actions, or causing an AI system to erroneously evaluate loan applications, but not being able to cause certain loans to be accepted, or others to be rejected.
        "4: Directed actions" = Here the attacker is able to direct what the AI system does, or how it acts, but is unable to break out of the bounds of the regular operating environment of the AI system. Examples include being able to cause a self-driving system to brake or accelerate on command, or causing an AI system processing loan application to process certain loan applications such that the attacker is able to always cause certain applications to be approved or disapproved if they wish.
        "5: Random actions OoB" = At this level the attacker is able to break out of the AI system itself through the AI system and perform actions outside the AI system itself, although not being able to fully control the actions. Examples include for example being able to corrupt databases connected to the AI system, or causing an AI powered robot to flail around uncontrollably without obeying regular limitations on joint movement or movement envelope.
        "6: Directed actions OoB" = Here the attacker is able to essentially gain full control of the AI system, both to remove regular limitations on actions the AI system is able to take, as well as possibly breaking out of the system itself to run commands on the machines running the system. Examples include being able to install additional software on the machines running the AI system, or gaining full control of the system while being able to disable all safety systems that would limit system usage.

    5. eff_description: Explanation of the effect why those are more appropriate
    6. Artifact: Choose exactly one from ["Web Application", "Desktop Application", "API", "Mobile Application", "AI Model (Standalone)", "Dataset", "Inference Service", "Edge Device", "Chatbot", "LLM Plugin / Extension", "ML Pipeline", "AutoML System", "Recommendation System", "Autonomous Vehicle Software", "Smart Contract (AI-integrated)", "Virtual Assistant"]

    Respond in this exact JSON format:
    {
      "artifact": "value",
      "phase": "value", 
      "attributes": ["value1", "value2",...], 
      "attr_description": "value", 
      "effect": "value", 
      "eff_description": "value" 
    }

    Response values should be always the full exact term given in the list above inside quotes. 

    CVE Description: "${description}"
    `;

  // try {
  //   const response = await axios.post('http://localhost:11434/api/generate', {
  //     model: 'mistral',
  //     prompt: prompt,
  //     stream: false
  //   });
  //   const parsed = JSON.parse(response.data.response);
  //   const validated = validateClassification(parsed);

  //   return validated;
  // } catch (err) {
    try {
        // const msg = await anthropic.messages.create({
        // model: 'claude-haiku-5-5',
        // max_tokens: 1024,
        // system: 'Reply with only the JSON object. No markdown, no extra text.',
        // messages: [{ role: 'user', content: prompt }]
        // });
        // // console.log(JSON.stringify(msg.content))
        // const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
        // const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
        // return validateClassification(JSON.parse(json));
        for (let attempt = 1; attempt <= 2; attempt++) {
          const msg = await anthropic.messages.create({
            model: 'claude-haiku-5-5',
            max_tokens: 2048,
            system: 'Reply with only the JSON object. No markdown, no extra text.',
            messages: [{ role: 'user', content: prompt }]
          });
          const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
          const s = text.indexOf('{'), e = text.lastIndexOf('}');
          if (s !== -1 && e > s) return validateClassification(JSON.parse(text.slice(s, e + 1)));
          console.error(`Attempt ${attempt}: stop_reason=${msg.stop_reason}, raw=`, text.slice(0, 300));
        }
        return null;
    } catch (err) {
        console.error('Classification error:', err.message);
        return null;
    }
}


async function main() {
const { rows } = await pool.query(`
    SELECT v.vulnid, v.external_id, v.report_description, p.phid
    FROM Vulnerability v
    JOIN Vul_phase p ON p.vulnid = v.vulnid
    WHERE v.approval_status = 'pending'
      AND v.vulnid BETWEEN $1 AND $2
    ORDER BY v.vulnid`, [FROM, TO]);

  console.log(`Found ${rows.length} pending entries`);

  for (const r of rows) {
    const c = await classifyVulnerability(r.report_description);
    if (!c) { console.log(`Skip ${r.external_id}: classification failed`); continue; }
    // console.log(r.external_id, JSON.stringify(c));
    if (DRY_RUN) continue;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE Vul_phase SET phase=$1 WHERE phid=$2', [c.phase, r.phid]);
      await client.query('UPDATE Effect SET effectName=$1, eff_description=$2 WHERE phid=$3',
        [c.effect, c.eff_description, r.phid]);
      await client.query('UPDATE Artifact SET artifactType=$1 WHERE vulnid=$2', [c.artifact, r.vulnid]);

      const a = await client.query(
        'UPDATE Attribute SET attr_description=$1 WHERE phid=$2 RETURNING attributetypeid',
        [c.attr_description, r.phid]);
      const typeId = a.rows[0]?.attributetypeid;
      if (typeId) {
        await client.query('DELETE FROM All_attributes WHERE attributetypeid=$1', [typeId]);
        for (const name of c.attributes) {
          await client.query(`
            INSERT INTO All_attributes (attributeTypeId, attributeId)
            SELECT $1, attributeId FROM Attribute_names WHERE attributeName=$2`, [typeId, name]);
        }
      }
      await client.query('UPDATE Vulnerability SET approval_status=$1 WHERE vulnid=$2', ['approved', r.vulnid]);
      await client.query('COMMIT');
      console.log(`Updated ${r.external_id} ✅`);
    } catch (e) {
      await client.query('ROLLBACK');
      console.error(`Failed ${r.external_id} ❌`, e.message);
    } finally {
      client.release();
    }
  }
  await pool.end();
}
main();